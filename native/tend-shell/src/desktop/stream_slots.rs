use std::{
    collections::HashMap,
    hash::Hash,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

struct Slot {
    stream_id: String,
    cancellation: Arc<AtomicBool>,
}

pub struct StreamSlots<Key>(Mutex<HashMap<Key, Slot>>);

impl<Key> Default for StreamSlots<Key> {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl<Key: Eq + Hash> StreamSlots<Key> {
    fn locked(&self) -> std::sync::MutexGuard<'_, HashMap<Key, Slot>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn begin(&self, key: Key, stream_id: &str) -> Arc<AtomicBool> {
        let cancellation = Arc::new(AtomicBool::new(false));
        let next = Slot { stream_id: stream_id.to_owned(), cancellation: Arc::clone(&cancellation) };
        if let Some(previous) = self.locked().insert(key, next) {
            previous.cancellation.store(true, Ordering::Release);
        }
        cancellation
    }

    pub fn registered(&self, key: &Key, stream_id: &str) -> Option<Arc<AtomicBool>> {
        self.locked()
            .get(key)
            .filter(|slot| slot.stream_id == stream_id)
            .map(|slot| Arc::clone(&slot.cancellation))
    }

    pub fn cancel_attempt(&self, key: &Key, stream_id: &str) {
        let mut slots = self.locked();
        if slots.get(key).is_some_and(|slot| slot.stream_id == stream_id)
            && let Some(slot) = slots.remove(key)
        {
            slot.cancellation.store(true, Ordering::Release);
        }
    }

    pub fn finish(&self, key: &Key, cancellation: &Arc<AtomicBool>) {
        let mut slots = self.locked();
        if slots.get(key).is_some_and(|slot| Arc::ptr_eq(&slot.cancellation, cancellation)) {
            slots.remove(key);
        }
    }

    pub fn cancel(&self, key: &Key) {
        if let Some(slot) = self.locked().remove(key) {
            slot.cancellation.store(true, Ordering::Release);
        }
    }

    pub fn cancel_where(&self, mut gone: impl FnMut(&Key) -> bool) {
        self.locked().retain(|key, slot| {
            if gone(key) {
                slot.cancellation.store(true, Ordering::Release);
                false
            } else {
                true
            }
        });
    }

    pub fn cancel_all(&self) {
        self.cancel_where(|_| true);
    }

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.locked().len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_delayed_stop_and_completion_cannot_cancel_a_successor() {
        let slots = StreamSlots::<String>::default();
        let old = slots.begin("main".into(), "attempt-1");
        let current = slots.begin("main".into(), "attempt-2");
        slots.cancel_attempt(&"main".into(), "attempt-1");
        slots.finish(&"main".into(), &old);
        assert!(old.load(Ordering::Acquire));
        assert!(!current.load(Ordering::Acquire));
        assert_eq!(slots.len(), 1);
        slots.cancel_attempt(&"main".into(), "attempt-2");
        assert!(current.load(Ordering::Acquire));
        assert_eq!(slots.len(), 0);
    }

    #[test]
    fn beginning_a_reader_cancels_the_one_it_replaces_and_only_that_one() {
        let slots = StreamSlots::<String>::default();
        let first = slots.begin("main".into(), "first");
        let detached = slots.begin("detached-station-prs".into(), "detached-1");
        let second = slots.begin("main".into(), "second");
        assert!(first.load(Ordering::Acquire));
        assert!(!second.load(Ordering::Acquire));
        assert!(!detached.load(Ordering::Acquire));
        slots.cancel(&"detached-station-prs".into());
        assert!(detached.load(Ordering::Acquire));
        assert!(!second.load(Ordering::Acquire));
    }

    #[test]
    fn pane_readers_are_independent_and_a_window_takes_only_its_own_down() {
        let slots = StreamSlots::<(String, String)>::default();
        let left = slots.begin(("main".into(), "left".into()), "left");
        let right = slots.begin(("main".into(), "right".into()), "right");
        let detached = slots.begin(("detached".into(), "d".into()), "d");
        slots.cancel(&("main".into(), "left".into()));
        assert!(left.load(Ordering::Acquire));
        assert!(!right.load(Ordering::Acquire));
        slots.cancel_where(|(label, _)| label == "main");
        assert!(right.load(Ordering::Acquire));
        assert!(!detached.load(Ordering::Acquire));
        slots.cancel_all();
        assert!(detached.load(Ordering::Acquire));
        assert_eq!(slots.len(), 0);
    }

    #[test]
    fn an_old_generation_cannot_erase_its_replacement_and_a_stop_beats_a_late_start() {
        let slots = StreamSlots::<(String, String)>::default();
        let key = ("main".to_string(), "chat".to_string());
        let first = slots.begin(key.clone(), "chat");
        let second = slots.begin(key.clone(), "chat");
        slots.finish(&key, &first);
        slots.cancel(&key);
        assert!(first.load(Ordering::Acquire));
        assert!(second.load(Ordering::Acquire));
        let registered = slots.begin(key.clone(), "chat");
        slots.cancel(&key);
        assert!(registered.load(Ordering::Acquire));
        assert!(slots.registered(&key, "chat").is_none());
    }
}
