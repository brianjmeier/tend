#![allow(clippy::let_underscore_must_use, reason = "tauri::command's async return-type check expands to a module-level non-binding let")]

use std::{
    ptr::NonNull,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

use block2::{DynBlock, RcBlock};
use objc2::{
    AnyThread, define_class, msg_send,
    rc::{Retained, autoreleasepool},
    runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject},
};
use objc2_foundation::{NSError, NSString, NSUUID};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNMutableNotificationContent, UNNotification, UNNotificationPresentationOptions, UNNotificationRequest,
    UNNotificationSettings, UNUserNotificationCenter, UNUserNotificationCenterDelegate,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::oneshot;

use crate::{notify::Note, outside::open_detached, update_stager::Shape};

const ANSWERED_EVENT: &str = "tend://notifications-answered";

static ASKING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Stand {
    Allowed,
    Asking,
    Blocked,
}

// macOS already says denied while its question is still open.
fn stand_of(status: UNAuthorizationStatus, asking: bool) -> Stand {
    match status {
        UNAuthorizationStatus::Authorized | UNAuthorizationStatus::Provisional => Stand::Allowed,
        _ if asking => Stand::Asking,
        _ => Stand::Blocked,
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and Presenter does not implement Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = AnyThread]
    struct Presenter;

    unsafe impl NSObjectProtocol for Presenter {}

    unsafe impl UNUserNotificationCenterDelegate for Presenter {
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn will_present(&self, _center: &UNUserNotificationCenter, _notification: &UNNotification, present: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>) {
            present.call((UNNotificationPresentationOptions::Banner | UNNotificationPresentationOptions::List,));
        }
    }
);

impl Presenter {
    fn new() -> Retained<Self> {
        // SAFETY: NSObject's init takes nothing and answers with the object.
        unsafe { msg_send![Self::alloc(), init] }
    }
}

// macOS ends a program that asks for its notification center from outside an app.
fn center() -> Result<Retained<UNUserNotificationCenter>, String> {
    let executable = std::env::current_exe().map_err(|error| format!("Tend could not find where it runs from: {error}"))?;
    if !Shape::MacBundle.is_top(&Shape::MacBundle.application_of(&executable)?) {
        return Err(format!("{} is not in an app, so macOS shows no notifications from it", executable.display()));
    }
    Ok(UNUserNotificationCenter::currentNotificationCenter())
}

fn refusal(error: *mut NSError) -> Option<String> {
    // SAFETY: macOS hands a completion handler either null or an error that lives through the call.
    unsafe { error.as_ref() }.map(|error| error.localizedDescription().to_string())
}

/// macOS shows its question once, and answers from what the person chose after that.
pub fn ask<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let center = center()?;
    // The center holds its delegate weakly, so this one is kept for as long as Tend runs.
    let presenter: &'static Presenter = Box::leak(Box::new(Presenter::new()));
    center.setDelegate(Some(ProtocolObject::from_ref(presenter)));
    let app = app.clone();
    let answered = RcBlock::new(move |allowed: Bool, error: *mut NSError| {
        ASKING.store(false, Ordering::Relaxed);
        if let Err(error) = app.emit(ANSWERED_EVENT, ()) {
            eprintln!("[tend] the answer about notifications could not be announced: {error}");
        }
        if !allowed.as_bool() {
            let why = refusal(error).unwrap_or_else(|| "they are turned off for Tend".to_owned());
            eprintln!("[tend] macOS does not let Tend send notifications: {why}");
        }
    });
    ASKING.store(true, Ordering::Relaxed);
    center.requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert, &answered);
    Ok(())
}

/// A completion handler macOS calls once, and what it was told.
fn once<T: 'static>() -> (impl Fn(T), oneshot::Receiver<T>) {
    let (tell, told) = oneshot::channel();
    let tell = Mutex::new(Some(tell));
    let heard = move |answer| {
        if let Some(tell) = tell.lock().ok().and_then(|mut held| held.take()) {
            drop(tell.send(answer));
        }
    };
    (heard, told)
}

fn read_status() -> Result<oneshot::Receiver<UNAuthorizationStatus>, String> {
    let center = center()?;
    let (tell, told) = once();
    // SAFETY: macOS hands the handler settings that live through the call.
    let read = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| tell(unsafe { settings.as_ref() }.authorizationStatus()));
    center.getNotificationSettingsWithCompletionHandler(&read);
    Ok(told)
}

async fn stand() -> Result<Stand, String> {
    // Read first: an answer that lands in between then says asking for a moment, never a false blocked.
    let asking = ASKING.load(Ordering::Relaxed);
    let status = autoreleasepool(|_| read_status())?.await.map_err(|_| "macOS did not say whether Tend may send notifications".to_owned())?;
    Ok(stand_of(status, asking))
}

fn add(note: &Note) -> Result<oneshot::Receiver<Option<String>>, String> {
    let center = center()?;
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&note.title));
    content.setBody(&NSString::from_str(&note.body));
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSUUID::UUID().UUIDString(), &content, None);
    let (tell, told) = once();
    let added = RcBlock::new(move |error: *mut NSError| tell(refusal(error)));
    center.addNotificationRequest_withCompletionHandler(&request, Some(&added));
    Ok(told)
}

// macOS takes a note it will not show without a word, so whether it may be shown is read first.
pub async fn post(note: &Note) -> Result<(), String> {
    match stand().await? {
        Stand::Allowed => {}
        Stand::Asking => return Err("macOS is still asking whether Tend may send notifications".to_owned()),
        Stand::Blocked => return Err("macOS blocks Tend's notifications".to_owned()),
    }
    match autoreleasepool(|_| add(note))?.await {
        Ok(None) => Ok(()),
        Ok(Some(why)) => Err(format!("the notification could not be shown: {why}")),
        Err(_) => Err("macOS did not say whether the notification was shown".to_owned()),
    }
}

#[tauri::command]
pub(crate) async fn notifications_stand() -> Result<Stand, String> {
    stand().await
}

#[tauri::command]
pub(crate) fn notifications_settings(app: AppHandle) -> Result<(), String> {
    let page = format!("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id={}", app.config().identifier);
    open_detached(page.as_ref(), |error| format!("System Settings could not be opened: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outside_an_app_asking_is_refused_in_words_and_the_program_goes_on() {
        assert!(ask(tauri::test::mock_app().handle()).is_err());
        assert!(add(&Note { title: "Fixer".to_owned(), body: "Which branch?".to_owned() }).is_err());
        assert!(read_status().is_err());
    }

    #[test]
    fn a_denial_counts_as_blocked_only_once_the_question_is_answered() {
        assert_eq!(stand_of(UNAuthorizationStatus::Denied, true), Stand::Asking);
        assert_eq!(stand_of(UNAuthorizationStatus::NotDetermined, true), Stand::Asking);
        assert_eq!(stand_of(UNAuthorizationStatus::Denied, false), Stand::Blocked);
        assert_eq!(stand_of(UNAuthorizationStatus::NotDetermined, false), Stand::Blocked);
        for asking in [true, false] {
            assert_eq!(stand_of(UNAuthorizationStatus::Authorized, asking), Stand::Allowed);
        }
    }

    #[test]
    fn a_handler_called_again_is_heard_once_and_one_never_called_is_an_error() {
        let (tell, mut told) = once();
        tell(1);
        tell(2);
        assert_eq!(told.try_recv(), Ok(1));
        let (dropped, never) = once::<u8>();
        drop(dropped);
        assert!(never.blocking_recv().is_err());
    }
}
