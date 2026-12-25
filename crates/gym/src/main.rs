//! Run one local clock. The browser brings its entire UI, including the same
//! Rust engine. Only changes and occasional time samples cross the network.
mod config;
mod outputs;
mod session;
use axum::serve::ListenerExt;

use axum::{
    Router,
    body::Body,
    extract::{
        ConnectInfo, Path, State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    http::{HeaderMap, StatusCode, header},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::get,
};
use config::Config;
use outputs::Outputs;
use serde_json::json;
use session::{Action, Request, Session};
use std::{
    env,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{
    net::TcpListener,
    sync::watch,
    time::{sleep, timeout},
};

type Shared = Arc<Room>;
const HTML: &str = include_str!("../../../dist/index.html");

struct Room {
    cfg: Arc<Config>,
    session: Mutex<Session>,
    outputs: Outputs,
    changed: watch::Sender<u64>,
    birth: Instant,
}

impl Room {
    fn now(&self) -> u64 {
        self.birth.elapsed().as_millis() as u64
    }

    // One writer at a time. Never hold the session lock during network I/O.
    fn apply(&self, req: Option<Request>, coach: bool) -> (u64, String) {
        let mut session = self.session.lock().unwrap();
        let now = self.now();
        let previous = session.revision;
        self.outputs.send(session.advance(now));
        let mut problem = None;
        let mut sent_ms = None;
        if let Some(cmd) = req {
            if matches!(cmd.action, Action::Sync) {
                sent_ms = cmd.sent_ms;
            } else if !coach {
                problem = Some("This screen is read-only.");
            } else {
                match session.apply(cmd, now) {
                    Ok(effect) => {
                        self.outputs.send(effect);
                        self.outputs.send(session.advance(now));
                    }
                    Err(reason) => problem = Some(reason),
                }
            }
        }
        if previous != session.revision {
            self.changed.send_replace(session.revision);
        }
        let mut data = json!({
            "revision":session.revision,"nowMs":now,"phase":session.phase,
            "positionMs":session.position(now),"workout":session.workout,
            "durations":session.clock.blocks().iter().map(|b|b.seconds).collect::<Vec<_>>(),
            "displayUrl":format!("http://{}/display",self.cfg.listen),
            "wled":self.cfg.wled.is_some(),"sonos":self.cfg.sonos.is_some(),
            "warning":self.outputs.warning(),
        });
        if let Some(reason) = problem {
            data["problem"] = json!(reason);
        }
        if let Some(sent) = sent_ms {
            data["sentMs"] = json!(sent);
        }
        (session.revision, data.to_string())
    }
    async fn run(self: Arc<Self>) {
        let mut changed = self.changed.subscribe();
        loop {
            let delay = {
                let mut session = self.session.lock().unwrap();
                let previous = session.revision;
                let now = self.now();
                self.outputs.send(session.advance(now));
                if previous != session.revision {
                    self.changed.send_replace(session.revision);
                }
                session.wait_ms(now)
            };
            if let Some(ms) = delay {
                tokio::select! { _=sleep(Duration::from_millis(ms))=>{}, _=changed.changed()=>{} }
            } else if changed.changed().await.is_err() {
                break;
            }
        }
    }
}

fn allowed(cfg: &Config, peer: SocketAddr) -> bool {
    match peer {
        SocketAddr::V4(addr) => cfg.can_control(*addr.ip()),
        _ => false,
    }
}
async fn boundary(State(room): State<Shared>, req: axum::extract::Request, next: Next) -> Response {
    let host = req
        .headers()
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !room.cfg.accepts_host(host) {
        return StatusCode::MISDIRECTED_REQUEST.into_response();
    }
    if req.uri().path().starts_with("/room/")
        && req
            .headers()
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok())
            != Some(format!("http://{host}").as_str())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers.insert(header::X_FRAME_OPTIONS, "DENY".parse().unwrap());
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    headers.insert(header::REFERRER_POLICY, "no-referrer".parse().unwrap());
    res
}
async fn page(
    State(room): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    uri: axum::http::Uri,
    headers: HeaderMap,
) -> Html<String> {
    let coach = uri.path() == "/" && allowed(&room.cfg, peer);
    let role = if coach { "coach" } else { "display" };
    let host = headers[header::HOST].to_str().unwrap();
    Html(
        HTML.replacen(
            "<head>",
            &format!(r#"<head><meta name="progg-room" content="{role}">"#),
            1,
        )
        .replacen("connect-src 'none'", &format!("connect-src ws://{host}"), 1),
    )
}

async fn connect(
    State(room): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(role): Path<String>,
    ws: WebSocketUpgrade,
) -> Response {
    let coach = role == "coach";
    if (coach && !allowed(&room.cfg, peer)) || (!coach && role != "display") {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_message_size(8192)
        .max_frame_size(8192)
        .on_upgrade(move |socket| serve_socket(socket, room, coach))
}

async fn serve_socket(mut socket: WebSocket, room: Shared, coach: bool) {
    let mut updates = room.changed.subscribe();
    let (mut revision, mut frame) = room.apply(None, false);
    loop {
        if !matches!(
            timeout(
                Duration::from_secs(3),
                socket.send(Message::Text(frame.into()))
            )
            .await,
            Ok(Ok(()))
        ) {
            return;
        }
        (revision, frame) = tokio::select! {
            item=socket.recv()=> {
                match item {
                    Some(Ok(Message::Text(text))) => {
                        let Ok(cmd)=serde_json::from_str::<Request>(&text) else {return;};
                        room.apply(Some(cmd),coach)
                    }
                    Some(Ok(Message::Ping(_)|Message::Pong(_)))=>room.apply(None,false),
                    _=>return,
                }
            }
            ok=async {updates.wait_for(|changed|*changed>revision).await.is_ok()}=> {
                if !ok {return;}
                room.apply(None,false)
            }
        }
    }
}

async fn cue(Path(name): Path<String>, headers: HeaderMap) -> Response {
    let data: &'static [u8] = match name.as_str() {
        "go.mp3" => include_bytes!("../cues/go.mp3"),
        "rest.mp3" => include_bytes!("../cues/rest.mp3"),
        "finish.mp3" => include_bytes!("../cues/finish.mp3"),
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, "audio/mpeg")
        .header(header::ACCEPT_RANGES, "bytes");
    // Single ranges cover speaker probes and seeking. Serve the whole small
    // file if the client requests several ranges or another range unit.
    let bounds = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split_once('='))
        .filter(|(unit, bounds)| unit.eq_ignore_ascii_case("bytes") && !bounds.contains(','));
    let bytes = if let Some((_, bounds)) = bounds {
        let range = bounds.trim().split_once('-');
        let Some((start, end)) = range.and_then(|(a, b)| {
            if a.is_empty() {
                let suffix: usize = b.parse().ok()?;
                return (suffix > 0).then_some((data.len().saturating_sub(suffix), data.len() - 1));
            }
            let start: usize = a.parse().ok()?;
            let end = if b.is_empty() {
                data.len() - 1
            } else {
                b.parse::<usize>().ok()?.min(data.len() - 1)
            };
            (start <= end).then_some((start, end))
        }) else {
            return response
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{}", data.len()))
                .body(Body::empty())
                .unwrap();
        };
        response = response.status(StatusCode::PARTIAL_CONTENT).header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{}", data.len()),
        );
        &data[start..=end]
    } else {
        data
    };
    response
        .header(header::CONTENT_LENGTH, bytes.len())
        .body(Body::from(bytes))
        .unwrap()
}

#[tokio::main]
async fn main() -> Result<(), &'static str> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let usage = "progg-gym [--config gym.local.json]";
    let cfg = match &args[..] {
        [] => Config::default(),
        [flag] if flag == "--help" => {
            println!("{usage}");
            return Ok(());
        }
        [flag] if flag == "--version" => {
            println!("{}", env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        [flag, path] if flag == "--config" => Config::from_path(Some(path.as_ref()))?,
        _ => return Err(usage),
    };
    serve(cfg).await
}

// Only the browser test harness can impersonate a speaker on this computer.
// The shipped binary always rejects Sonos with a loopback listener.
#[cfg(test)]
#[tokio::test]
#[ignore = "fixture launched by tests/gym.mjs"]
async fn mock_hardware_room() {
    let path = env::var_os("PROGG_TEST_ROOM").unwrap();
    let mut cfg = Config::from_path(Some(path.as_ref())).unwrap();
    for endpoint in [
        &cfg.wled.as_ref().unwrap().url,
        &cfg.sonos.as_ref().unwrap().home_assistant,
    ] {
        assert_eq!(
            reqwest::Url::parse(endpoint).unwrap().host_str(),
            Some("127.0.0.1")
        );
    }
    cfg.listen = "127.0.0.1:0".parse().unwrap();
    serve(cfg).await.unwrap();
}

async fn serve(mut cfg: Config) -> Result<(), &'static str> {
    let listener = TcpListener::bind(cfg.listen)
        .await
        .map_err(|_| "Could not bind the configured room address.")?;
    cfg.listen.set_port(
        listener
            .local_addr()
            .map_err(|_| "Missing bind address.")?
            .port(),
    );
    let cfg = Arc::new(cfg);
    let room = Arc::new(Room {
        cfg: cfg.clone(),
        session: Mutex::new(Session::default()),
        outputs: Outputs::new(cfg.clone())?,
        birth: Instant::now(),
        changed: watch::channel(0).0,
    });
    let router = Router::new()
        .route("/", get(page))
        .route("/display", get(page))
        .route("/room/{role}", get(connect))
        .route("/cues/{name}", get(cue))
        .layer(middleware::from_fn_with_state(room.clone(), boundary))
        .with_state(room.clone());
    println!(
        "Coach http://{}/\nTV    http://{}/display",
        cfg.listen, cfg.listen
    );
    println!(
        "WLED {} · Sonos {}",
        if cfg.wled.is_some() { "enabled" } else { "off" },
        if cfg.sonos.is_some() {
            "enabled"
        } else {
            "off"
        }
    );
    tokio::spawn(room.run());
    axum::serve(
        listener.tap_io(|tcp| {
            let _ = tcp.set_nodelay(true);
        }),
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = tokio::signal::ctrl_c().await;
    })
    .await
    .map_err(|_| "Room server stopped unexpectedly.")
}
