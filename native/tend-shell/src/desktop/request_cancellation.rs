//! Window-owned unary reads. Registration precedes dispatch so stop cannot
//! overtake startup; shutting down a cloned socket interrupts a blocked read.
use std::{
    collections::HashMap,
    net::Shutdown,
    os::unix::net::UnixStream,
    sync::{Arc, Mutex},
};

#[derive(Default)]
pub struct RequestCancellation(Mutex<(bool, Option<UnixStream>)>);
impl RequestCancellation {
    pub fn attach(&self, stream: &UnixStream) -> Result<(), ()> {
        let mut state = self.0.lock().map_err(|_| ())?;
        if state.0 {
            return Err(());
        }
        state.1 = Some(stream.try_clone().map_err(|_| ())?);
        Ok(())
    }
    pub fn cancel(&self) {
        if let Ok(mut state) = self.0.lock() {
            state.0 = true;
            if let Some(stream) = state.1.take() {
                #[allow(clippy::let_underscore_must_use, reason = "a socket already closed is what the shutdown was for")]
                let _ = stream.shutdown(Shutdown::Both);
            }
        }
    }
}
#[derive(Default)]
pub struct RequestSlots(Mutex<HashMap<(String, String), Arc<RequestCancellation>>>);
impl RequestSlots {
    pub fn register(&self, window: &str, id: &str) -> Result<(), ()> {
        let mut slots = self.0.lock().map_err(|_| ())?;
        let key = (window.to_owned(), id.to_owned());
        if slots.len() >= 256 || slots.contains_key(&key) {
            return Err(());
        }
        slots.insert(key, Arc::new(RequestCancellation::default()));
        Ok(())
    }
    pub fn get(&self, window: &str, id: &str) -> Result<Arc<RequestCancellation>, ()> {
        self.0
            .lock()
            .map_err(|_| ())?
            .get(&(window.to_owned(), id.to_owned()))
            .cloned()
            .ok_or(())
    }
    pub fn finish(&self, window: &str, id: &str, owner: &Arc<RequestCancellation>) {
        if let Ok(mut slots) = self.0.lock() {
            let key = (window.to_owned(), id.to_owned());
            if slots
                .get(&key)
                .is_some_and(|value| Arc::ptr_eq(value, owner))
            {
                slots.remove(&key);
            }
        }
    }
    pub fn cancel(&self, window: &str, id: &str) {
        if let Ok(mut slots) = self.0.lock() {
            if let Some(owner) = slots.remove(&(window.to_owned(), id.to_owned())) {
                owner.cancel();
            }
        }
    }
    pub fn cancel_window(&self, window: Option<&str>) {
        if let Ok(mut slots) = self.0.lock() {
            slots.retain(|(label, _), owner| {
                if window.is_none_or(|window| window == label) {
                    owner.cancel();
                    false
                } else {
                    true
                }
            });
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    #[test]
    fn cancellation_interrupts_a_blocked_socket_and_prevents_late_attach() {
        let (mut input, _output) = UnixStream::pair().unwrap();
        let owner = RequestCancellation::default();
        owner.attach(&input).unwrap();
        let reader = std::thread::spawn(move || input.read(&mut [0; 1]));
        owner.cancel();
        assert_eq!(reader.join().unwrap().unwrap(), 0);
        let (input, _) = UnixStream::pair().unwrap();
        assert!(owner.attach(&input).is_err());
    }
    #[test]
    fn stop_before_dispatch_and_window_retirement_release_only_their_reads() {
        let slots = RequestSlots::default();
        slots.register("one", "read").unwrap();
        slots.register("two", "read").unwrap();
        let old = slots.get("one", "read").unwrap();
        slots.cancel("one", "read");
        assert!(slots.get("one", "read").is_err());
        slots.register("one", "read").unwrap();
        slots.finish("one", "read", &old);
        assert!(slots.get("one", "read").is_ok());
        slots.cancel_window(Some("one"));
        assert!(slots.get("one", "read").is_err());
        assert!(slots.get("two", "read").is_ok());
        slots.cancel_window(None);
        assert!(slots.get("two", "read").is_err());
    }
}
