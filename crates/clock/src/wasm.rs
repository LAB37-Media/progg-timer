//! Each WebAssembly instance holds one timeline. Only numbers cross the boundary.
//! No Javascript-owned pointers, network access, bindings generator or shared state.
use super::{Kind, Timeline, station};
use std::cell::RefCell;

thread_local! { static CLOCK: RefCell<Option<Timeline>> = const { RefCell::new(None) }; }
fn read<T>(f: impl FnOnce(&Timeline) -> T) -> T {
    CLOCK.with_borrow(|slot| f(slot.as_ref().unwrap()))
}

#[unsafe(no_mangle)]
pub extern "C" fn load(work: u32, rest: u32, rounds: u32, lead: u32, up: bool) -> usize {
    let t = Timeline::new(work, rest, rounds, lead, up);
    let len = t.as_ref().map_or(0, |t| t.blocks().len());
    CLOCK.set(t);
    len
}
#[unsafe(no_mangle)]
pub extern "C" fn lengthen(i: usize, seconds: u32) -> bool {
    CLOCK.with_borrow_mut(|slot| slot.as_mut().is_some_and(|t| t.lengthen(i, seconds)))
}
#[unsafe(no_mangle)]
pub extern "C" fn index_at(ms: f64) -> usize {
    read(|t| t.index_at(ms as u64))
}
#[unsafe(no_mangle)]
pub extern "C" fn digits(i: usize, ms: f64) -> f64 {
    read(|t| t.blocks().get(i).map_or(0., |b| b.digits(ms as u64) as f64))
}
#[unsafe(no_mangle)]
pub extern "C" fn duration() -> i32 {
    read(|t| t.duration_ms().map_or(-1, |ms| ms as i32))
}
#[unsafe(no_mangle)]
pub extern "C" fn start(i: usize) -> u32 {
    read(|t| {
        t.blocks()
            .get(i)
            .map_or_else(|| t.duration_ms().unwrap_or_default(), |b| b.start_ms)
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn kind(i: usize) -> Kind {
    read(|t| t.blocks().get(i).map_or(Kind::Finish, |b| b.kind))
}
#[unsafe(no_mangle)]
pub extern "C" fn round(i: usize) -> u32 {
    read(|t| t.blocks()[i].round)
}
#[unsafe(no_mangle)]
pub extern "C" fn seconds(i: usize) -> u32 {
    read(|t| t.blocks()[i].seconds)
}
#[unsafe(no_mangle)]
pub extern "C" fn ticks(i: usize) -> bool {
    read(|t| t.ticks(i))
}
#[unsafe(no_mangle)]
pub extern "C" fn hold(i: usize) -> u32 {
    read(|t| t.blocks()[i].hold_ms())
}
#[unsafe(no_mangle)]
pub extern "C" fn destination(group: u32, round: u32, n: u32) -> u32 {
    station(group, round, n)
}
