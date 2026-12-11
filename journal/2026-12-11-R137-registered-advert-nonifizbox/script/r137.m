// R137 throwaway guest: registers _remotepairing-pairable-host._tcp as "R137Test" with the system's mDNSResponder.
// SPDX-License-Identifier: GPL-3.0-or-later
#import <UIKit/UIKit.h>
#include <dns_sd.h>
#include <arpa/inet.h>

static DNSServiceRef ref;
static NSString *report = @"not started";

static void cb(DNSServiceRef s, DNSServiceFlags f, DNSServiceErrorType e, const char *n, const char *t, const char *d, void *c) {
    report = [NSString stringWithFormat:@"registered cb err=%d name=%s type=%s", e, n, t];
    NSLog(@"R137 %@", report);
    [[NSNotificationCenter defaultCenter] postNotificationName:@"r137" object:nil];
}

@interface VC : UIViewController
@property UILabel *l;
@end
@implementation VC
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.whiteColor;
    self.l = [[UILabel alloc] initWithFrame:CGRectInset(self.view.bounds, 20, 80)];
    self.l.numberOfLines = 0; self.l.textColor = UIColor.blackColor;
    self.l.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:self.l];
    [[NSNotificationCenter defaultCenter] addObserverForName:@"r137" object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n) { [self show]; }];
    DNSServiceErrorType e = DNSServiceRegister(&ref, 0, 0, "R137Test", "_remotepairing-pairable-host._tcp", NULL, NULL, htons(49137), 0, NULL, cb, NULL);
    report = [NSString stringWithFormat:@"DNSServiceRegister returned %d", e];
    NSLog(@"R137 %@", report);
    if (e == 0) DNSServiceSetDispatchQueue(ref, dispatch_get_main_queue());
    [self show];
}
- (void)show { self.l.text = [@"R137 advert\n" stringByAppendingString:report]; }
@end

@interface SD : UIResponder <UIWindowSceneDelegate>
@property UIWindow *window;
@end
@implementation SD
- (void)scene:(UIScene *)s willConnectToSession:(UISceneSession *)ss options:(UISceneConnectionOptions *)o {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)s];
    self.window.rootViewController = [VC new];
    [self.window makeKeyAndVisible];
}
@end
@interface AD : UIResponder <UIApplicationDelegate>
@end
@implementation AD
- (UISceneConfiguration *)application:(UIApplication *)a configurationForConnectingSceneSession:(UISceneSession *)s options:(UISceneConnectionOptions *)o {
    UISceneConfiguration *c = [[UISceneConfiguration alloc] initWithName:@"Default" sessionRole:s.role];
    c.delegateClass = SD.class; return c;
}
@end
int main(int argc, char **argv) { @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(AD.class)); } }
