use reqwest::{Url, header::HeaderValue};
use serde::Deserialize;
use std::{
    env, fs,
    net::{Ipv4Addr, SocketAddrV4},
    path::Path,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Wled {
    pub url: String,
    pub base: u8,
    pub work: u8,
    pub rest: u8,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sonos {
    pub home_assistant: String,
    pub entity: String,
    pub volume: u8,
    #[serde(skip)]
    pub authorization: Option<HeaderValue>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Config {
    pub listen: SocketAddrV4,
    pub coaches: Vec<Ipv4Addr>,
    pub wled: Option<Wled>,
    pub sonos: Option<Sonos>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            listen: SocketAddrV4::new(Ipv4Addr::LOCALHOST, 3737),
            coaches: vec![],
            wled: None,
            sonos: None,
        }
    }
}
fn local(ip: &Ipv4Addr) -> bool {
    ip.is_loopback() || ip.is_private()
}

fn controller_url(input: &str, path: &str) -> Result<String, &'static str> {
    let bad = "Use an HTTP(S) base URL on the local network without a path, credentials or query.";
    let mut url = Url::parse(input).map_err(|_| bad)?;
    let host = url.host_str().ok_or(bad)?;
    let private = host.parse::<Ipv4Addr>().is_ok_and(|ip| local(&ip))
        || host == "localhost"
        || host.ends_with(".local");
    if !private
        || !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err(bad);
    }
    url.set_path(path);
    Ok(url.into())
}
impl Config {
    pub fn from_path(path: Option<&Path>) -> Result<Self, &'static str> {
        let Some(path) = path else {
            return Ok(Self::default());
        };
        let raw = fs::read(path).map_err(|_| "Could not read the room configuration.")?;
        let mut cfg: Self = serde_json::from_slice(&raw)
            .map_err(|_| "Invalid room configuration. See the example in docs.")?;
        cfg.validate()?;
        if let Some(sonos) = &mut cfg.sonos {
            let token = env::var("PROGG_HA_TOKEN")
                .map_err(|_| "Sonos requires PROGG_HA_TOKEN in the environment.")?;
            if token.trim().is_empty() {
                return Err("Missing Home Assistant token.");
            }
            let mut auth = HeaderValue::from_str(&format!("Bearer {token}"))
                .map_err(|_| "Invalid Home Assistant token.")?;
            auth.set_sensitive(true);
            sonos.authorization = Some(auth);
        }
        Ok(cfg)
    }

    fn validate(&mut self) -> Result<(), &'static str> {
        if !local(self.listen.ip()) || !self.coaches.iter().all(local) {
            return Err(
                "Bind to loopback or a specific private IPv4 address. Use private addresses for coaches.",
            );
        }
        if let Some(w) = &mut self.wled {
            w.url = controller_url(&w.url, "/json/state")?;
            if [w.base, w.work, w.rest]
                .iter()
                .any(|id| !(1..=250).contains(id))
                || w.base == w.work
                || w.base == w.rest
                || w.work == w.rest
            {
                return Err("Choose three distinct saved WLED presets between 1 and 250.");
            }
        }
        if let Some(s) = &mut self.sonos {
            s.home_assistant =
                controller_url(&s.home_assistant, "/api/services/media_player/play_media")?;
            let id = s.entity.strip_prefix("media_player.").unwrap_or("");
            if id.is_empty()
                || !id
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
                || !(1..=100).contains(&s.volume)
            {
                return Err("Use one Sonos media_player entity and a volume between 1 and 100.");
            }
            if self.listen.ip().is_loopback() {
                return Err(
                    "The speaker needs to reach the controller. Set listen to the private IPv4 address of this computer.",
                );
            }
        }
        Ok(())
    }

    pub fn can_control(&self, peer: Ipv4Addr) -> bool {
        peer.is_loopback() || peer == *self.listen.ip() || self.coaches.contains(&peer)
    }
    pub fn accepts_host(&self, host: &str) -> bool {
        host == self.listen.to_string()
            || (self.listen.ip().is_loopback()
                && host == format!("localhost:{}", self.listen.port()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn default_is_loopback_only_and_no_outputs() {
        let cfg = Config::default();
        assert!(cfg.wled.is_none() && cfg.sonos.is_none());
        assert!(cfg.can_control(Ipv4Addr::LOCALHOST));
        assert!(!cfg.can_control(Ipv4Addr::new(192, 168, 0, 9)));
        assert!(!cfg.accepts_host("external.invalid:3737"));
        assert!(cfg.accepts_host("127.0.0.1:3737"));
    }
    #[test]
    fn speaker_needs_a_reachable_controller_even_with_local_home_assistant() {
        let mut cfg: Config = serde_json::from_str(
            r#"{"sonos":{"home_assistant":"http://127.0.0.1:8123","entity":"media_player.gym","volume":25}}"#
        ).unwrap();
        assert!(cfg.validate().unwrap_err().contains("speaker"));
    }
    #[test]
    fn config_is_local_and_rejects_mistakes() {
        for input in [
            r#"{"listen":"0.0.0.0:80"}"#,
            r#"{"listen":"203.0.113.1:3737"}"#,
            r#"{"sonos":{"home_assistant":"http://127.example.local","entity":"media_player.gym","volume":25}}"#,
            r#"{"wled":{"url":"https://external.invalid","base":1,"work":2,"rest":3}}"#,
            r#"{"wled":{"url":"http://127.0.0.1","base":2,"work":2,"rest":3}}"#,
            r#"{"sonos":{"home_assistant":"http://127.0.0.1","entity":"media_player.","volume":120}}"#,
        ] {
            let mut cfg: Config = serde_json::from_str(input).unwrap();
            assert!(cfg.validate().is_err());
        }
    }
}
