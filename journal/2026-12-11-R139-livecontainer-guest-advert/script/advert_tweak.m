// R139: a tweak dylib for LiveContainer's Tweaks folder: when a guest loads it, it registers
// _remotepairing-pairable-host._tcp (TXT name=R139Guest ...) with the system's mDNSResponder.
// SPDX-License-Identifier: GPL-3.0-or-later
#import <Foundation/Foundation.h>
#include <dns_sd.h>
#include <arpa/inet.h>

static DNSServiceRef ref;

__attribute__((constructor)) static void r139_advert(void) {
    TXTRecordRef txt; char buf[512]; TXTRecordCreate(&txt, sizeof buf, buf);
    const char *kv[][2] = {{"name","R139Guest"},{"identifier","8A1F5B52-0F7E-4B6D-9C11-139139139139"},{"flags","1"},{"minVer","17"},{"model","Mac17,7"},{"authTag","AAAAAAAA"}};
    for (int i = 0; i < 6; i++) TXTRecordSetValue(&txt, kv[i][0], (uint8_t)strlen(kv[i][1]), kv[i][1]);
    DNSServiceErrorType e = DNSServiceRegister(&ref, 0, 0, "8A1F5B52-0F7E-4B6D-9C11-139139139139", "_remotepairing-pairable-host._tcp", NULL, NULL, htons(49139), TXTRecordGetLength(&txt), TXTRecordGetBytesPtr(&txt), NULL, NULL);
    NSLog(@"R139 DNSServiceRegister returned %d", e);
    if (e == 0) DNSServiceSetDispatchQueue(ref, dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0));
}
