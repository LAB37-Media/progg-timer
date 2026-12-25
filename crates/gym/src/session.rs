use progg_clock::{Kind, Timeline};
use serde::{Deserialize, Serialize};

// Keep the same portable tuple as #gym1 links and PNG cards. The server validates
// independently of the editor. A circuit counts laps, all other modes count sets.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Workout(String, String, u32, u32, u32, u32, Vec<String>);

fn label(s: &str, max: usize) -> bool {
    !s.trim().is_empty()
        && s.encode_utf16().count() <= max
        && !s.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

impl Workout {
    fn build(&self) -> Option<Timeline> {
        let Self(mode, title, work, rest, count, lead, stations) = self;
        if !label(title, 38) || (mode != "Stations" && !stations.is_empty()) {
            return None;
        }
        let rounds = match mode.as_str() {
            "Stations"
                if (2..=6).contains(&stations.len())
                    && *rest >= 5
                    && stations.iter().all(|s| label(s, 22)) =>
            {
                count.checked_mul(stations.len() as u32)?
            }
            "Rounds" | "Tabata" => *count,
            "EMOM" if *work == 60 && *rest == 0 => *count,
            "Countdown" | "For time" | "AMRAP" if *count == 1 && *rest == 0 => 1,
            _ => return None,
        };
        Timeline::new(*work, *rest, rounds, *lead, mode == "For time")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Idle,
    Playing,
    Paused,
    Done,
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Effect {
    Boundary { kind: Kind, hold_ms: u32 },
    Cancel,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Sync,
    Load,
    Start,
    Pause,
    Resume,
    Reset,
    Skip,
    Extend,
    Finish,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub action: Action,
    pub revision: Option<u64>,
    pub block: Option<usize>,
    pub workout: Option<Workout>,
    pub sent_ms: Option<f64>,
}

pub struct Session {
    pub workout: Workout,
    pub clock: Timeline,
    pub revision: u64,
    pub phase: Phase,
    anchor: u64,
    offset: u64,
    last_block: Option<usize>,
}
impl Default for Session {
    fn default() -> Self {
        let workout = Workout(
            "Stations".into(),
            "Engine circuit".into(),
            60,
            20,
            2,
            10,
            ["SkiErg", "Row", "Sled push", "Wall balls"]
                .map(String::from)
                .to_vec(),
        );
        Self {
            clock: workout.build().unwrap(),
            workout,
            revision: 0,
            phase: Phase::Idle,
            anchor: 0,
            offset: 0,
            last_block: None,
        }
    }
}

impl Session {
    pub fn position(&self, now: u64) -> u64 {
        if self.phase == Phase::Playing {
            self.offset + now.saturating_sub(self.anchor)
        } else {
            self.offset
        }
    }
    fn change(&mut self, phase: Phase, position: u64, now: u64) {
        self.phase = phase;
        self.offset = position;
        self.anchor = now;
        self.revision += 1;
    }

    /// The next wake-up comes from the timeline. No frame or network tick is
    /// part of the clock. Idle, paused and uncapped sessions need no polling.
    pub fn wait_ms(&self, now: u64) -> Option<u64> {
        if self.phase != Phase::Playing {
            return None;
        }
        let pos = self.position(now);
        let end = self.clock.current(pos)?.end_ms()?;
        Some(u64::from(end).saturating_sub(pos))
    }
    pub fn advance(&mut self, now: u64) -> Option<Effect> {
        if self.phase != Phase::Playing {
            return None;
        }
        let pos = self.position(now);
        let i = self.clock.index_at(pos);
        if self.last_block == Some(i) {
            return None;
        }
        self.last_block = Some(i);
        let (kind, start, hold_ms) = if let Some(block) = self.clock.blocks().get(i) {
            (block.kind, block.start_ms, block.hold_ms())
        } else {
            let end = self.clock.duration_ms()?;
            self.change(Phase::Done, end.into(), now);
            (Kind::Finish, end, 3000)
        };
        let late = pos.saturating_sub(start.into());
        // A sleeping laptop must not replay old alerts when its lid opens.
        if kind == Kind::Ready || late > 250 {
            return None;
        }
        Some(Effect::Boundary {
            kind,
            hold_ms: hold_ms.saturating_sub(late as u32),
        })
    }

    pub fn apply(&mut self, req: Request, now: u64) -> Result<Option<Effect>, &'static str> {
        if req.revision != Some(self.revision) {
            return Err("The timer changed. Check the screen and try again.");
        }
        let pos = self.position(now);
        let i = self.clock.index_at(pos);
        let block = self.clock.blocks().get(i).copied();
        let same = Some(i) == req.block;
        let mut signal = None;
        use Phase::*;
        match (req.action, self.phase) {
            (Action::Load, Idle | Done) => {
                let next = req.workout.ok_or("Missing workout.")?;
                let timeline = next.build().ok_or("Check the workout details.")?;
                self.clock = timeline;
                self.workout = next;
                self.last_block = None;
                self.change(Idle, 0, now);
            }
            (Action::Start, Idle) => {
                self.last_block = None;
                self.change(Playing, 0, now);
            }
            (Action::Pause, Playing) => {
                self.change(Paused, pos, now);
                signal = Some(Effect::Cancel);
            }
            (Action::Resume, Paused) => self.change(Playing, pos, now),
            (Action::Reset, Paused | Done) => {
                self.clock = self.workout.build().ok_or("Check the workout.")?;
                self.last_block = None;
                self.change(Idle, 0, now);
                signal = Some(Effect::Cancel);
            }
            (Action::Skip, Playing | Paused)
                if same
                    && (self.phase == Paused || block.is_some_and(|b| b.kind == Kind::Ready)) =>
            {
                let next = self
                    .clock
                    .blocks()
                    .get(i + 1)
                    .ok_or("Already on the last block.")?
                    .start_ms;
                self.change(self.phase, next.into(), now);
            }
            (Action::Finish, Playing | Paused) if same && block.is_some_and(|b| b.up) => {
                self.change(Done, pos, now);
                signal = Some(Effect::Boundary {
                    kind: Kind::Finish,
                    hold_ms: 3000,
                });
            }
            (Action::Extend, Playing) if same => {
                let b = block.ok_or("The workout ended.")?;
                if b.kind == Kind::Ready || b.up {
                    return Err("Cannot extend this block.");
                }
                if u64::from(b.end_ms().unwrap_or_default()) <= pos + 3250 {
                    return Err("The next cue has already begun.");
                }
                if !self.clock.lengthen(i, b.seconds + 15) {
                    return Err("This block has reached its limit.");
                }
                self.revision += 1;
            }
            _ => return Err("That control is no longer available."),
        }
        Ok(signal)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn cmd(s: &mut Session, action: Action, now: u64) -> Option<Effect> {
        let req = Request {
            action,
            revision: Some(s.revision),
            block: Some(s.clock.index_at(s.position(now))),
            workout: None,
            sent_ms: None,
        };
        let effect = s.apply(req, now).unwrap();
        s.advance(now).or(effect)
    }
    #[test]
    fn one_cue_per_change_and_no_replay_after_resume() {
        let mut s = Session::default();
        assert_eq!(s.wait_ms(0), None);
        assert_eq!(cmd(&mut s, Action::Start, 0), None);
        assert_eq!(s.wait_ms(0), Some(10000));
        assert_eq!(
            s.advance(10000),
            Some(Effect::Boundary {
                kind: Kind::Work,
                hold_ms: 3000
            })
        );
        assert_eq!(s.advance(10001), None);
        assert_eq!(cmd(&mut s, Action::Pause, 10002), Some(Effect::Cancel));
        assert_eq!(s.wait_ms(12345), None);
        assert_eq!(cmd(&mut s, Action::Resume, 12002), None);
        assert_eq!(
            s.advance(72000),
            Some(Effect::Boundary {
                kind: Kind::Rest,
                hold_ms: 3000
            })
        );
        assert_eq!(
            s.advance(632000),
            Some(Effect::Boundary {
                kind: Kind::Finish,
                hold_ms: 3000
            })
        );
        assert_eq!(s.phase, Phase::Done);
        assert_eq!(s.position(700000), 630000);
    }
    #[test]
    fn stale_commands_and_late_poll() {
        let mut s = Session::default();
        cmd(&mut s, Action::Start, 0);
        let mut req = Request {
            action: Action::Skip,
            revision: Some(0),
            block: Some(0),
            workout: None,
            sent_ms: None,
        };
        assert!(s.apply(req, 1).is_err());
        assert_eq!(s.advance(19000), None);
        req = Request {
            action: Action::Skip,
            revision: Some(s.revision),
            block: Some(0),
            workout: None,
            sent_ms: None,
        };
        assert!(s.apply(req, 19000).is_err());
        assert_eq!(s.position(19000), 19000);
        cmd(&mut s, Action::Extend, 19000);
        assert_eq!(s.clock.duration_ms(), Some(645000));
        assert_eq!(s.advance(700000), None);
        assert_eq!(s.phase, Phase::Done);
        cmd(&mut s, Action::Reset, 700001);
        assert_eq!(s.clock.duration_ms(), Some(630000));
    }
    #[test]
    fn waking_after_a_long_sleep_does_not_wrap_the_lateness_check() {
        let mut s = Session::default();
        cmd(&mut s, Action::Start, 0);
        assert_eq!(s.advance((1u64 << 32) + 630000), None);
        assert_eq!(s.phase, Phase::Done);
    }
    #[test]
    fn parse_cards_and_invalid_inputs() {
        for input in [
            r#"["Rounds","Too many",90,0,61,10,[]]"#,
            r#"["For time","Bad",0,5,1,10,[]]"#,
            r#"["Stations","Bad",10,4,1,0,["A","B"]]"#,
            r#"["Stations","Bad",10,5,1,0,["A","\u202eB"]]"#,
        ] {
            assert!(
                serde_json::from_str::<Workout>(input)
                    .unwrap()
                    .build()
                    .is_none()
            );
        }
        let mut s = Session::default();
        let load = serde_json::from_str(
            r#"{"action":"load","revision":0,"workout":["For time","Open",0,0,1,0,[]]}"#,
        )
        .unwrap();
        s.apply(load, 0).unwrap();
        cmd(&mut s, Action::Start, 42);
        assert_eq!(s.wait_ms(42), None);
        assert_eq!(
            cmd(&mut s, Action::Finish, 42042),
            Some(Effect::Boundary {
                kind: Kind::Finish,
                hold_ms: 3000
            })
        );
        assert_eq!(s.position(49000), 42000);
    }
}
