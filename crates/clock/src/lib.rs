//! The same timeline runs in a browser and in a local room. All boundaries are
//! integer milliseconds from Start. Sampling a late frame never advances a counter.

#[cfg(target_arch = "wasm32")]
mod wasm;

pub const MAX_SECONDS: u32 = 5400;
pub const COUNT_INS: [u32; 7] = [0, 5, 10, 15, 20, 30, 60];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub enum Kind {
    Ready,
    Work,
    Rest,
    Finish,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Block {
    pub kind: Kind,
    pub start_ms: u32,
    pub seconds: u32,
    pub round: u32,
    pub up: bool,
}

impl Block {
    pub fn open(self) -> bool {
        self.up && self.seconds == 0
    }

    pub fn end_ms(self) -> Option<u32> {
        (!self.open()).then_some(self.start_ms + self.seconds * 1000)
    }

    pub fn digits(self, elapsed_ms: u64) -> u64 {
        if self.up {
            elapsed_ms.saturating_sub(self.start_ms.into()) / 1000
        } else {
            u64::from(self.end_ms().unwrap_or_default())
                .saturating_sub(elapsed_ms)
                .div_ceil(1000)
        }
    }

    pub fn hold_ms(self) -> u32 {
        if self.kind == Kind::Ready {
            0
        } else if self.open() {
            3000
        } else {
            3000.min(self.seconds * 1000)
        }
    }
}

#[derive(Clone, Debug)]
pub struct Timeline {
    blocks: Vec<Block>,
}

impl Timeline {
    /// A zero-length work block is reserved for an uncapped count-up.
    pub fn new(work: u32, rest: u32, rounds: u32, lead: u32, up: bool) -> Option<Self> {
        if !COUNT_INS.contains(&lead)
            || !(1..=60).contains(&rounds)
            || rest > 1800
            || (up && (rounds != 1 || rest != 0))
            || !((up && work == 0) || (10..=MAX_SECONDS).contains(&work))
        {
            return None;
        }
        let mut blocks = Vec::with_capacity((2 * rounds) as usize);
        let mut start_ms = 0;
        let mut push = |kind, seconds, round| {
            blocks.push(Block {
                kind,
                seconds,
                round,
                start_ms,
                up: up && kind == Kind::Work,
            });
            start_ms += seconds * 1000;
        };
        if lead != 0 {
            push(Kind::Ready, lead, 0);
        }
        for r in 0..rounds {
            push(Kind::Work, work, r);
            if rest > 0 && r + 1 < rounds {
                push(Kind::Rest, rest, r);
            }
        }
        Some(Self { blocks })
    }

    pub fn blocks(&self) -> &[Block] {
        &self.blocks
    }
    pub fn duration_ms(&self) -> Option<u32> {
        self.blocks.last()?.end_ms()
    }

    /// The length is also the sentinel for a completed workout.
    pub fn index_at(&self, ms: u64) -> usize {
        self.blocks
            .partition_point(|b| b.end_ms().is_some_and(|end| u64::from(end) <= ms))
    }
    pub fn current(&self, ms: u64) -> Option<Block> {
        self.blocks.get(self.index_at(ms)).copied()
    }
    pub fn ticks(&self, index: usize) -> bool {
        self.blocks.get(index).is_some_and(|b| {
            b.kind == Kind::Ready
                || b.seconds >= 30
                || (b.seconds > 5 && index + 1 == self.blocks.len())
        })
    }

    /// Only lengthen a finite block, in 15 second steps. The caller also checks
    /// that no countdown has started. This method supports restoring a saved run.
    pub fn lengthen(&mut self, index: usize, seconds: u32) -> bool {
        let Some(block) = self.blocks.get_mut(index) else {
            return false;
        };
        if seconds == block.seconds {
            return true;
        }
        if block.open()
            || block.kind == Kind::Ready
            || seconds > MAX_SECONDS
            || seconds < block.seconds
            || !(seconds - block.seconds).is_multiple_of(15)
        {
            return false;
        }
        let extra = (seconds - block.seconds) * 1000;
        block.seconds = seconds;
        for b in &mut self.blocks[index + 1..] {
            b.start_ms += extra;
        }
        true
    }
}

pub fn station(group: u32, round: u32, count: u32) -> u32 {
    if count == 0 {
        return 0;
    }
    (group % count + round % count) % count
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_boundaries_and_clock_directions() {
        let t = Timeline::new(90, 0, 6, 10, false).unwrap();
        assert_eq!(t.duration_ms(), Some(550000));
        for (i, b) in t.blocks().iter().enumerate() {
            let at = u64::from(b.start_ms);
            assert_eq!(t.index_at(at), i);
            assert_eq!(b.digits(at), b.seconds.into());
            if i > 0 {
                let prior = t.current(at - 1).unwrap();
                assert_eq!(prior.digits(at - 1), 1);
            }
        }
        assert_eq!(t.current(549999).unwrap().round, 5);
        assert!(t.current(550000).is_none());
        let open = Timeline::new(0, 0, 1, 5, true).unwrap();
        assert_eq!(open.duration_ms(), None);
        assert_eq!(open.current(7_205_325).unwrap().digits(7_205_325), 7200);
        assert_eq!(
            open.current(5_000_000_000).unwrap().digits(5_000_000_000),
            4_999_995
        );
        assert!(!open.ticks(1));
    }
    #[test]
    fn short_rotations_and_extensions() {
        let mut t = Timeline::new(20, 1, 2, 10, false).unwrap();
        assert!(t.ticks(0) && !t.ticks(1) && t.ticks(3));
        assert_eq!(t.current(30_000).unwrap().hold_ms(), 1000);
        assert!(!t.lengthen(0, 25));
        assert!(!t.lengthen(1, 21));
        assert!(t.lengthen(1, 35));
        assert_eq!(t.current(45_000).unwrap().kind, Kind::Rest);
        assert_eq!(t.duration_ms(), Some(66_000));
        assert_eq!(t.blocks().last().unwrap().kind, Kind::Work);
        assert!(t.ticks(1));
        for n in 2..=6 {
            for i in 0..n {
                assert_eq!(station(i, n, n), i);
            }
        }
    }
    #[test]
    fn rejects_invalid_and_bounds_the_longest_session() {
        for args in [
            (0, 0, 1, 0, false),
            (10, 0, 0, 0, false),
            (10, 0, 61, 0, false),
            (10, 0, 1, 3, false),
            (0, 0, 2, 0, true),
            (10, 1801, 2, 0, false),
        ] {
            assert!(Timeline::new(args.0, args.1, args.2, args.3, args.4).is_none());
        }
        let t = Timeline::new(5400, 1800, 60, 60, false).unwrap();
        assert_eq!(t.blocks().len(), 120);
        assert_eq!(t.duration_ms(), Some(430_260_000));
    }
}
