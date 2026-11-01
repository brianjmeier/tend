pub mod board;
pub mod r#gen;
pub mod next;
pub mod stream;
pub mod transcript;

use serde::Serialize;
use serde::de::DeserializeOwned;

/// One procedure of the wire: the name a call posts to, the input it takes and the answer it gives.
/// Sealed, so the only procedures are the ones this crate defines: today's wire, generated from the
/// TS code (`r#gen`), and the ones the Gardens model adds (`next::procedures`), each input refusing
/// a field it does not name (KI-28).
pub trait Procedure: sealed::Sealed {
    const NAME: &'static str;
    type Input: Serialize + DeserializeOwned;
    type Output: Serialize + DeserializeOwned;
}

mod sealed {
    pub trait Sealed {}
}
