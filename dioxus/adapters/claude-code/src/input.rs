//! The program's standard input, written one whole line at a time by a task of its own: a line is
//! queued the moment it is sent, so a future dropped after its first poll has still sent it, and
//! none is ever cut short.

use std::future::Future;
use std::io;

use futures::channel::{mpsc, oneshot};
use futures::{AsyncWrite, AsyncWriteExt, StreamExt};
use serde_json::Value;

type Line = (String, oneshot::Sender<io::Result<()>>);

#[derive(Clone)]
pub(crate) struct Input(mpsc::UnboundedSender<Line>);

impl Input {
    /// Writes what is sent into `input` in order, until a write fails or every sender is dropped.
    pub(crate) fn start(mut input: Box<dyn AsyncWrite + Send + Unpin>) -> Input {
        let (lines, mut queued) = mpsc::unbounded::<Line>();
        tokio::spawn(async move {
            while let Some((line, written)) = queued.next().await {
                let result = match input.write_all(line.as_bytes()).await {
                    Ok(()) => input.flush().await,
                    Err(error) => Err(error),
                };
                let failed = result.is_err();
                let _ = written.send(result);
                if failed {
                    return;
                }
            }
        });
        Input(lines)
    }

    /// Queues `message` as one line at once; the future answers once it is written.
    pub(crate) fn send(&self, message: &Value) -> impl Future<Output = io::Result<()>> + Send + 'static {
        let (written, heard) = oneshot::channel();
        let queued = self.0.unbounded_send((format!("{message}\n"), written));
        async move {
            let closed = || io::Error::from(io::ErrorKind::BrokenPipe);
            queued.map_err(|_| closed())?;
            heard.await.map_err(|_| closed())?
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::pin::Pin;
    use std::sync::{Arc, Mutex};
    use std::task::{Context, Poll};

    use futures::FutureExt;
    use serde_json::json;

    use super::Input;

    /// Takes one byte a poll, so every line needs many polls to be written.
    struct Slow(Arc<Mutex<Vec<u8>>>, bool);

    impl futures::AsyncWrite for Slow {
        fn poll_write(mut self: Pin<&mut Self>, cx: &mut Context<'_>, buf: &[u8]) -> Poll<std::io::Result<usize>> {
            self.1 = !self.1;
            if self.1 {
                cx.waker().wake_by_ref();
                return Poll::Pending;
            }
            self.0.lock().unwrap().push(buf[0]);
            Poll::Ready(Ok(1))
        }
        fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }
        fn poll_close(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
            Poll::Ready(Ok(()))
        }
    }

    #[tokio::test]
    async fn a_line_sent_and_dropped_after_one_poll_is_still_written_whole_before_the_next() {
        let wrote = Arc::new(Mutex::new(Vec::new()));
        let input = Input::start(Box::new(Slow(wrote.clone(), false)));
        assert!(input.send(&json!({ "type": "interrupt" })).now_or_never().is_none(), "the write takes many polls");
        input.send(&json!({ "type": "next" })).await.unwrap();
        assert_eq!(String::from_utf8(wrote.lock().unwrap().clone()).unwrap(), "{\"type\":\"interrupt\"}\n{\"type\":\"next\"}\n");
    }
}
