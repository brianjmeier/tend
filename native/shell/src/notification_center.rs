use std::sync::Mutex;

use block2::{DynBlock, RcBlock};
use objc2::{
    AnyThread, define_class, msg_send,
    rc::{Retained, autoreleasepool},
    runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject},
};
use objc2_foundation::{NSError, NSString, NSUUID};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotification, UNNotificationPresentationOptions, UNNotificationRequest, UNUserNotificationCenter,
    UNUserNotificationCenterDelegate,
};
use tokio::sync::oneshot;

use crate::{notify::Note, update_stager::Shape};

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
pub fn ask() -> Result<(), String> {
    let center = center()?;
    // The center holds its delegate weakly, so this one is kept for as long as Tend runs.
    let presenter: &'static Presenter = Box::leak(Box::new(Presenter::new()));
    center.setDelegate(Some(ProtocolObject::from_ref(presenter)));
    let answered = RcBlock::new(|allowed: Bool, error: *mut NSError| {
        if !allowed.as_bool() {
            let why = refusal(error).unwrap_or_else(|| "they are turned off for Tend".to_owned());
            eprintln!("[tend] macOS does not let Tend send notifications: {why}");
        }
    });
    center.requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert, &answered);
    Ok(())
}

fn add(note: &Note) -> Result<oneshot::Receiver<Option<String>>, String> {
    let center = center()?;
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(&note.title));
    content.setBody(&NSString::from_str(&note.body));
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSUUID::UUID().UUIDString(), &content, None);
    let (tell, told) = oneshot::channel();
    let tell = Mutex::new(Some(tell));
    let added = RcBlock::new(move |error: *mut NSError| {
        if let Some(tell) = tell.lock().ok().and_then(|mut held| held.take()) {
            drop(tell.send(refusal(error)));
        }
    });
    center.addNotificationRequest_withCompletionHandler(&request, Some(&added));
    Ok(told)
}

pub async fn post(note: &Note) -> Result<(), String> {
    match autoreleasepool(|_| add(note))?.await {
        Ok(None) => Ok(()),
        Ok(Some(why)) => Err(format!("the notification could not be shown: {why}")),
        Err(_) => Err("macOS did not say whether the notification was shown".to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outside_an_app_asking_is_refused_in_words_and_the_program_goes_on() {
        assert!(ask().is_err());
        assert!(add(&Note { title: "Fixer".to_owned(), body: "Which branch?".to_owned() }).is_err());
    }
}
