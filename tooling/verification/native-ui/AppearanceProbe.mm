// QA target only. Public UIKit/WebKit observation; no product behavior changes.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

static const NSUInteger MaxRows = 120;
static const NSUInteger MaxBytes = 262144;

static WKWebView *FindWebView(UIView *view) {
    if ([view isKindOfClass:WKWebView.class]) return (WKWebView *)view;
    for (UIView *child in view.subviews) {
        WKWebView *found = FindWebView(child);
        if (found) return found;
    }
    return nil;
}

@interface TendQAAppearanceProbe : NSObject
@property(nonatomic, strong) NSTimer *timer;
@property(nonatomic, strong) NSMutableData *records;
@property(nonatomic, strong) NSURL *file;
@property(nonatomic) NSUInteger rows;
@property(nonatomic) NSTimeInterval deadline;
@property(nonatomic) BOOL pending;
@end

@implementation TendQAAppearanceProbe
+ (void)load {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (![NSBundle.mainBundle.bundleIdentifier hasPrefix:@"dev.tend.qa."]) return;
        static TendQAAppearanceProbe *probe;
        probe = [TendQAAppearanceProbe new];
        [probe start];
    });
}
- (void)start {
    NSURL *documents = [NSFileManager.defaultManager URLsForDirectory:NSDocumentDirectory
                                                          inDomains:NSUserDomainMask].firstObject;
    if (!documents) return;
    self.file = [documents URLByAppendingPathComponent:@"tend-appearance-probe.jsonl"];
    NSDictionary *attributes = [NSFileManager.defaultManager attributesOfItemAtPath:self.file.path error:nil];
    if ([attributes fileSize] > MaxBytes) return;
    NSData *existing = [NSData dataWithContentsOfURL:self.file];
    self.records = existing ? [existing mutableCopy] : [NSMutableData new];
    const unsigned char *bytes = (const unsigned char *)self.records.bytes;
    for (NSUInteger i = 0; i < self.records.length; i++) if (bytes[i] == '\n') self.rows++;
    self.deadline = NSProcessInfo.processInfo.systemUptime + 120;
    self.timer = [NSTimer scheduledTimerWithTimeInterval:1 target:self selector:@selector(sample)
                                              userInfo:nil repeats:YES];
}
- (void)append:(NSDictionary *)record {
    if (self.rows >= MaxRows) return;
    NSData *data = [NSJSONSerialization dataWithJSONObject:record options:NSJSONWritingSortedKeys error:nil];
    if (!data || data.length > 4096 || self.records.length + data.length + 1 > MaxBytes) return;
    [self.records appendData:data];
    [self.records appendBytes:"\n" length:1];
    self.rows++;
    [self.records writeToURL:self.file options:NSDataWritingAtomic error:nil];
    [NSFileManager.defaultManager setAttributes:@{NSFilePosixPermissions: @0600}
                                   ofItemAtPath:self.file.path error:nil];
}
- (void)sample {
    if (self.rows >= MaxRows || NSProcessInfo.processInfo.systemUptime >= self.deadline) {
        [self.timer invalidate];
        self.timer = nil;
        return;
    }
    if (self.pending) return;
    NSMutableOrderedSet<UIWindow *> *windows = [NSMutableOrderedSet new];
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if ([scene isKindOfClass:UIWindowScene.class])
            [windows addObjectsFromArray:((UIWindowScene *)scene).windows];
    }
    // The current Tao host can use UIApplication windows without a scene delegate.
    [windows addObjectsFromArray:UIApplication.sharedApplication.windows];
    WKWebView *web = nil;
    UIWindow *window = nil;
    for (UIWindow *candidate in windows) {
        if (candidate.hidden) continue;
        WKWebView *found = FindWebView(candidate);
        if (found) { window = candidate; web = found; break; }
    }
    NSMutableDictionary *record = [@{
        @"timestampMs": @((long long)(NSDate.date.timeIntervalSince1970 * 1000)),
        @"screenStyle": @(UIScreen.mainScreen.traitCollection.userInterfaceStyle),
        @"windowStyle": @(window.traitCollection.userInterfaceStyle),
        @"windowOverride": @(window.overrideUserInterfaceStyle),
        @"webViewStyle": @(web.traitCollection.userInterfaceStyle),
        @"webViewOverride": @(web.overrideUserInterfaceStyle),
        @"status": web ? @"ok" : @"no-webview"
    } mutableCopy];
    if (!web) { [self append:record]; return; }
    self.pending = YES;
    NSString *script = @"(() => {"
        "const key='__tendQAAppearanceProbe';"
        "if (!window[key]) { const media=matchMedia('(prefers-color-scheme: dark)');"
        "const state={media,count:0}; media.addEventListener('change',()=>{state.count=Math.min(1000000,state.count+1)}); window[key]=state; }"
        "const state=window[key], root=document.documentElement;"
        "const appearance=root.getAttribute('data-appearance');"
        "const surface=getComputedStyle(root).getPropertyValue('--color-surface').trim();"
        "return {matchesDark:state.media.matches,eventCount:state.count,"
        "appearance:['light','dark','system'].includes(appearance)?appearance:null,"
        "surface:/^(#[0-9a-fA-F]{3,8}|rgba?\\([0-9.,% ]{1,64}\\))$/.test(surface)?surface:null};"
        "})()";
    [web evaluateJavaScript:script completionHandler:^(id value, NSError *error) {
        self.pending = NO;
        if (NSProcessInfo.processInfo.systemUptime >= self.deadline) return;
        if (error || ![value isKindOfClass:NSDictionary.class]) record[@"status"] = @"javascript-error";
        else record[@"page"] = value;
        [self append:record];
    }];
}
@end
