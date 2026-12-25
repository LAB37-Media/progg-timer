//! Device calls are independent of the timer and each other. Each output
//! takes only the latest change, expires late alerts and never retries sound.
use crate::{
    config::{Config, Sonos, Wled},
    session::Effect,
};
use progg_clock::Kind;
use reqwest::{Client, header::AUTHORIZATION, redirect::Policy};
use serde_json::{Value, json};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::watch;

type Message = (Instant, Effect);
#[derive(Clone, Copy, Default)]
struct Failures {
    wled: bool,
    sonos: bool,
}
impl Failures {
    fn message(self) -> Option<&'static str> {
        match (self.wled, self.sonos) {
            (true, true) => Some("Check the WLED and Sonos connections."),
            (true, false) => Some("Check the WLED connection."),
            (false, true) => Some("Check the Sonos announcement connection."),
            (false, false) => None,
        }
    }
}
pub struct Outputs {
    tx: watch::Sender<Message>,
    status: watch::Receiver<Failures>,
}

fn light(wled: &Wled, effect: Effect) -> Option<Value> {
    match effect {
        Effect::Cancel => Some(json!({"ps":wled.base})),
        Effect::Boundary { kind, hold_ms } => {
            let ps = match kind {
                Kind::Work => wled.work,
                Kind::Rest | Kind::Finish => wled.rest,
                Kind::Ready => return None,
            };
            // Put the return preset in WLED's own playlist so the colour is
            // bounded even if the controller goes away after this request.
            Some(
                json!({"playlist":{"ps":[ps],"dur":[hold_ms.div_ceil(100).clamp(1,30)],
                "transition":[0],"repeat":1,"end":wled.base}}),
            )
        }
    }
}

fn announcement(sonos: &Sonos, base: &str, effect: Effect) -> Option<Value> {
    let Effect::Boundary { kind, .. } = effect else {
        return None;
    };
    let name = match kind {
        Kind::Work => "go",
        Kind::Rest => "rest",
        Kind::Finish => "finish",
        Kind::Ready => return None,
    };
    Some(json!({
        "entity_id":sonos.entity,"announce":true,
        "media_content_type":"music","media_content_id":format!("{base}/cues/{name}.mp3"),
        "extra":{"volume":sonos.volume}
    }))
}

impl Outputs {
    pub fn new(cfg: Arc<Config>) -> Result<Self, &'static str> {
        let (tx, _) = watch::channel((Instant::now(), Effect::Cancel));
        let (status_tx, status) = watch::channel(Failures::default());
        if cfg.wled.is_some() || cfg.sonos.is_some() {
            let http = Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .timeout(Duration::from_millis(1250))
                .build()
                .map_err(|_| "Could not initialize the room outputs.")?;
            for speaker in [false, true] {
                if (speaker && cfg.sonos.is_none()) || (!speaker && cfg.wled.is_none()) {
                    continue;
                }
                let mut rx = tx.subscribe();
                let cfg = cfg.clone();
                let http = http.clone();
                let warn = status_tx.clone();
                tokio::spawn(async move {
                    let mut lit_until = None;
                    let base = format!("http://{}", cfg.listen);
                    while rx.changed().await.is_ok() {
                        let (sent, effect) = *rx.borrow_and_update();
                        if effect != Effect::Cancel && sent.elapsed() > Duration::from_millis(250) {
                            continue;
                        }
                        let req = if speaker {
                            let s = cfg.sonos.as_ref().unwrap();
                            let Some(body) = announcement(s, &base, effect) else {
                                continue;
                            };
                            http.post(&s.home_assistant)
                                .header(AUTHORIZATION, s.authorization.as_ref().unwrap().clone())
                                .json(&body)
                        } else {
                            let w = cfg.wled.as_ref().unwrap();
                            match effect {
                                Effect::Cancel
                                    if lit_until.take().is_none_or(|t| t < Instant::now()) =>
                                {
                                    continue;
                                }
                                Effect::Boundary { hold_ms, .. } => {
                                    lit_until = Some(sent + Duration::from_millis(hold_ms.into()))
                                }
                                _ => {}
                            }
                            let Some(body) = light(w, effect) else {
                                continue;
                            };
                            http.post(&w.url).json(&body)
                        };
                        let failed = !req.send().await.is_ok_and(|r| r.status().is_success());
                        // A working output must never clear the other device's warning.
                        warn.send_modify(|f| {
                            let flag = if speaker { &mut f.sonos } else { &mut f.wled };
                            let new_failure = !*flag && failed;
                            *flag = failed;
                            if new_failure && let Some(message) = f.message() {
                                eprintln!("{message}");
                            }
                        });
                    }
                });
            }
        }
        Ok(Self { tx, status })
    }
    pub fn warning(&self) -> Option<&'static str> {
        self.status.borrow().message()
    }
    pub fn send(&self, effect: Option<Effect>) {
        if let Some(value) = effect {
            self.tx.send_replace((Instant::now(), value));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_preset_and_no_music_transport_actions() {
        let w = Wled {
            url: String::new(),
            base: 1,
            work: 2,
            rest: 3,
        };
        let s = Sonos {
            home_assistant: String::new(),
            entity: "media_player.gym".into(),
            volume: 65,
            authorization: None,
        };
        let short = Effect::Boundary {
            kind: Kind::Rest,
            hold_ms: 1000,
        };
        assert_eq!(
            light(&w, short).unwrap(),
            json!({"playlist":{"ps":[3],"dur":[10],"transition":[0],"repeat":1,"end":1}})
        );
        assert_eq!(light(&w, Effect::Cancel).unwrap(), json!({"ps":1}));
        assert_eq!(
            announcement(&s, "http://localhost:3737", short).unwrap(),
            json!({
                "entity_id":"media_player.gym","announce":true,"media_content_type":"music",
                "media_content_id":"http://localhost:3737/cues/rest.mp3","extra":{"volume":65}
            })
        );
        assert!(announcement(&s, "", Effect::Cancel).is_none());
    }
}
