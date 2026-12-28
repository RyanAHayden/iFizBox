// The tweak check (F620): the signer injects this after the tweaks a person added to an app (Tweaks.swift TweakCheck).
// The first time the app is open it asks dyld about each of them and lists them in an alert, loaded or did not load
// with dyld's reason. Loaded only says dyld mapped the file, not that the tweak does anything.
// native/build.sh builds it into the sideload app. SPDX-License-Identifier: GPL-3.0-or-later
#include <stdio.h>
#include <string.h>

// >>> reason: plain C, which native/test_sign.py compiles on the host
// dlerror()'s text runs to several lines of container paths; this keeps the part that says why.
static void shortReason(const char *err, char *out, size_t size) {
    const char *s, *from = err;
    size_t len;
    if ((s = strstr(err, "Library not loaded: ")) || (s = strstr(err, "Symbol not found: "))) {
        from = s, len = strcspn(s, "\n");
    } else if ((s = strstr(err, "tried: "))) {
        // tried: 'path' (why), 'path' (why): the first why that is more than a missing file
        const char *why = NULL;
        size_t n = 0;
        while ((s = strstr(s, "' ("))) {
            s += 3;
            const char *next = strstr(s, "), '");
            size_t l = next ? (size_t)(next - s) : strcspn(s, "\n");
            if (!next && l && s[l - 1] == ')') l--;
            if (!why || (!strncmp(why, "no such file", 12) && strncmp(s, "no such file", 12))) why = s, n = l;
        }
        if (why) from = why, len = n;
        else len = strcspn(from, "\n");
    } else {
        if (!strncmp(err, "dlopen(", 7) && (s = strstr(err, "): "))) from = s + 3;
        len = strcspn(from, "\n");
    }
    char text[1024];
    if (len >= sizeof text) len = sizeof text - 1;
    memcpy(text, from, len);
    text[len] = 0;
    // a quoted path keeps its file name only
    for (char *q = text; (q = strstr(q, "'/")); ) {
        char *end = strchr(q + 1, '\'');
        if (!end) break;
        char *name = end;
        while (name[-1] != '/') name--;
        memmove(q + 1, name, strlen(name) + 1);
        q = strchr(q + 1, '\'') + 1;
    }
    snprintf(out, size, "%s", text);
}
// <<< reason

#ifdef __OBJC__
#import <UIKit/UIKit.h>
#include <dlfcn.h>

// What this install was last told about, in the app's own defaults: the tweaks and the app's build.
static NSString *const shownKey = @"ifizbox.tweakcheck";

static NSString *report(NSArray<NSString *> *paths) {
    NSMutableArray *out = [NSMutableArray array];
    for (NSString *path in paths) {
        NSString *name = path.lastPathComponent;
        if (dlopen(path.UTF8String, RTLD_NOLOAD | RTLD_LAZY)) {
            [out addObject:[name stringByAppendingString:@": loaded"]];
            continue;
        }
        char why[200] = "It loaded only when asked again.";
        if (!dlopen(path.UTF8String, RTLD_LAZY)) {
            const char *err = dlerror();
            if (err) shortReason(err, why, sizeof why);
        }
        [out addObject:[NSString stringWithFormat:@"%@: did not load. %@", name, @(why) ?: @""]];
    }
    return [out componentsJoinedByString:@"\n\n"];
}

// Over whatever the app shows; while it has nowhere to put an alert (not active, its own alert up), tried again.
static void show(NSArray<NSString *> *paths, NSString *key, int tries) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        UIWindow *window = nil;
        for (UIScene *s in UIApplication.sharedApplication.connectedScenes) {
            if (s.activationState != UISceneActivationStateForegroundActive || ![s isKindOfClass:UIWindowScene.class]) continue;
            for (UIWindow *w in ((UIWindowScene *)s).windows)
                if (!window || w.isKeyWindow) window = w;
        }
        // optional in the protocol: an app delegate may have no window property
        id<UIApplicationDelegate> delegate = UIApplication.sharedApplication.delegate;
        if (!window && [delegate respondsToSelector:@selector(window)]) window = delegate.window;
        UIViewController *top = window.rootViewController;
        while (top.presentedViewController && !top.presentedViewController.isBeingDismissed) top = top.presentedViewController;
        if (UIApplication.sharedApplication.applicationState != UIApplicationStateActive || !top || top.isBeingPresented ||
            [top isKindOfClass:UIAlertController.class]) {
            if (tries < 40) show(paths, key, tries + 1); // then the next launch tries again
            return;
        }
        UIAlertController *a = [UIAlertController alertControllerWithTitle:@"Tweak Check" message:report(paths)
                                                            preferredStyle:UIAlertControllerStyleAlert];
        [a addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
        [top presentViewController:a animated:YES completion:^{
            [NSUserDefaults.standardUserDefaults setObject:key forKey:shownKey];
        }];
    });
}

__attribute__((constructor)) static void check(void) {
    NSString *file = [NSBundle.mainBundle.bundlePath stringByAppendingPathComponent:@"Frameworks/ifizbox-tweakcheck.plist"];
    NSDictionary *config = [NSDictionary dictionaryWithContentsOfFile:file];
    NSArray<NSString *> *paths = config[@"inject"];
    if (!paths.count) return;
    NSString *key = [NSString stringWithFormat:@"%@ %@", config[@"id"], NSBundle.mainBundle.infoDictionary[@"CFBundleVersion"]];
    if ([[NSUserDefaults.standardUserDefaults stringForKey:shownKey] isEqualToString:key]) return;
    __block id token = [NSNotificationCenter.defaultCenter addObserverForName:UIApplicationDidBecomeActiveNotification
        object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        [NSNotificationCenter.defaultCenter removeObserver:token];
        token = nil;
        show(paths, key, 0);
    }];
}
#endif
