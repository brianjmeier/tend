//! Where a proxied server's sign-in is kept on this machine: the macOS login keychain, owner-only
//! files elsewhere, or memory for a daemon that keeps none. A key and a value only ever travel as
//! hex, so no key can break out of the line it is written on.

use std::collections::BTreeMap;
use std::io;
use std::path::PathBuf;
use std::sync::Mutex;

use futures::FutureExt;
use tend_sdk::BoxFuture;
use tend_sdk::world::{Command, Exit, World};

/// What `security` answers for an item that is not there.
const MISSING: i32 = 44;

pub trait SecretStore: Send + Sync {
    fn read<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<Option<String>, String>>;
    fn write<'a>(&'a self, world: &'a World, key: &'a str, value: &'a str) -> BoxFuture<'a, Result<(), String>>;
    fn remove<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<(), String>>;
}

pub(crate) fn hex(text: &str) -> String {
    text.bytes().map(|byte| format!("{byte:02x}")).collect()
}

pub(crate) fn unhex(text: &str) -> Option<String> {
    let digits = text.trim().as_bytes();
    if !digits.len().is_multiple_of(2) {
        return None;
    }
    let bytes: Option<Vec<u8>> = digits.chunks(2).map(|pair| std::str::from_utf8(pair).ok().and_then(|pair| u8::from_str_radix(pair, 16).ok())).collect();
    String::from_utf8(bytes?).ok()
}

/// The login keychain through `security`. The value goes on its input as one line of an `-i`
/// script, never in an argument another process could read, and the key as hex there too.
pub struct Keychain {
    pub security: PathBuf,
    /// The service this install's sign-ins are kept under, its own (`Install::own_name`), so two
    /// installs never read or overwrite each other's.
    pub service: String,
}

impl Keychain {
    async fn run(&self, world: &World, args: &[&str], input: String) -> (Exit, String) {
        let mut command = Command::new(self.security.clone(), "/").args(args.iter().copied());
        command.stdin = input.into_bytes().into();
        let output = world.processes.run(command).await;
        (output.exit, String::from_utf8_lossy(&output.stdout).into_owned())
    }

    async fn find(&self, world: &World, key: &str) -> Result<Option<String>, String> {
        match self.run(world, &["find-generic-password", "-s", &self.service, "-a", &hex(key), "-w"], String::new()).await {
            (Exit::Code(0), out) => unhex(&out).map(Some).ok_or_else(|| "the keychain holds a proxied sign-in that does not read".to_owned()),
            (Exit::Code(MISSING), _) => Ok(None),
            (exit, _) => Err(format!("the keychain refused to read a proxied MCP sign-in ({exit:?})")),
        }
    }

    async fn keep(&self, world: &World, key: &str, value: &str) -> Result<(), String> {
        let line = format!("add-generic-password -U -s {} -a {} -w {}\n", self.service, hex(key), hex(value));
        let (exit, _) = self.run(world, &["-i"], line).await;
        match (exit, self.find(world, key).await?) {
            (Exit::Code(0), Some(kept)) if kept == value => Ok(()),
            (exit, _) => Err(format!("the keychain refused to keep a proxied MCP sign-in ({exit:?})")),
        }
    }

    async fn forget(&self, world: &World, key: &str) -> Result<(), String> {
        match self.run(world, &["delete-generic-password", "-s", &self.service, "-a", &hex(key)], String::new()).await {
            (Exit::Code(0 | MISSING), _) => Ok(()),
            (exit, _) => Err(format!("the keychain refused to forget a proxied MCP sign-in ({exit:?})")),
        }
    }
}

impl SecretStore for Keychain {
    fn read<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<Option<String>, String>> {
        self.find(world, key).boxed()
    }

    fn write<'a>(&'a self, world: &'a World, key: &'a str, value: &'a str) -> BoxFuture<'a, Result<(), String>> {
        self.keep(world, key, value).boxed()
    }

    fn remove<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<(), String>> {
        self.forget(world, key).boxed()
    }
}

/// One file per sign-in in a folder only the person can open, named by the key as hex.
pub struct SecretFiles {
    pub folder: PathBuf,
}

impl SecretFiles {
    fn path(&self, key: &str) -> PathBuf {
        self.folder.join(hex(key))
    }
}

impl SecretStore for SecretFiles {
    fn read<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<Option<String>, String>> {
        async move {
            match world.files.read(&self.path(key)).await {
                Ok(bytes) => String::from_utf8(bytes.to_vec()).map(Some).map_err(|error| error.to_string()),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(error) => Err(format!("a proxied MCP sign-in did not read: {error}")),
            }
        }
        .boxed()
    }

    fn write<'a>(&'a self, world: &'a World, key: &'a str, value: &'a str) -> BoxFuture<'a, Result<(), String>> {
        async move {
            world
                .files
                .write_private(&self.path(key), value.as_bytes().to_vec().into())
                .await
                .map_err(|error| format!("a proxied MCP sign-in was not kept: {error}"))
        }
        .boxed()
    }

    fn remove<'a>(&'a self, world: &'a World, key: &'a str) -> BoxFuture<'a, Result<(), String>> {
        async move { world.files.remove(&self.path(key)).await.map_err(|error| format!("a proxied MCP sign-in was not forgotten: {error}")) }.boxed()
    }
}

/// Sign-ins held only while the daemon runs: a daemon composed without a machine store.
#[derive(Default)]
pub struct MemorySecrets(Mutex<BTreeMap<String, String>>);

impl MemorySecrets {
    fn held(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, String>> {
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

impl SecretStore for MemorySecrets {
    fn read<'a>(&'a self, _world: &'a World, key: &'a str) -> BoxFuture<'a, Result<Option<String>, String>> {
        futures::future::ready(Ok(self.held().get(key).cloned())).boxed()
    }

    fn write<'a>(&'a self, _world: &'a World, key: &'a str, value: &'a str) -> BoxFuture<'a, Result<(), String>> {
        self.held().insert(key.to_owned(), value.to_owned());
        futures::future::ready(Ok(())).boxed()
    }

    fn remove<'a>(&'a self, _world: &'a World, key: &'a str) -> BoxFuture<'a, Result<(), String>> {
        self.held().remove(key);
        futures::future::ready(Ok(())).boxed()
    }
}
