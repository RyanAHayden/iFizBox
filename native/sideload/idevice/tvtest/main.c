// F612b: a tvOS app small enough to build without the tvOS SDK, to prove signing and installing on an Apple TV.
// One blue screen with a line of text. No headers: the few runtime calls are declared here and linked against the
// stubs build.py writes.
// SPDX-License-Identifier: GPL-3.0-or-later
typedef struct objc_object *id;
typedef struct objc_selector *SEL;
typedef struct objc_class *Class;
typedef struct { double x, y, w, h; } Rect;

extern Class objc_getClass(const char *);
extern Class objc_allocateClassPair(Class, const char *, unsigned long);
extern void objc_registerClassPair(Class);
extern signed char class_addMethod(Class, SEL, void *, const char *);
extern SEL sel_registerName(const char *);
extern void objc_msgSend(void);
extern int UIApplicationMain(int, char **, id, id);

#define MSG(ret, ...) ((ret (*)(__VA_ARGS__))objc_msgSend)

static id cls(const char *name) { return (id)objc_getClass(name); }
static id get(id o, const char *sel) { return MSG(id, id, SEL)(o, sel_registerName(sel)); }
static void set(id o, const char *sel, id v) { MSG(void, id, SEL, id)(o, sel_registerName(sel), v); }
static id string(const char *s) {
    return MSG(id, id, SEL, const char *)(cls("NSString"), sel_registerName("stringWithUTF8String:"), s);
}
static id framed(const char *name, Rect r) {
    return MSG(id, id, SEL, Rect)(get(cls(name), "alloc"), sel_registerName("initWithFrame:"), r);
}

static id window;

static signed char launched(id self, SEL cmd, id app, id options) {
    Rect screen = { 0, 0, 1920, 1080 };
    id label = framed("UILabel", screen);
    set(label, "setText:", string("Apple TV test app installed"));
    set(label, "setTextColor:", get(cls("UIColor"), "whiteColor"));
    MSG(void, id, SEL, long)(label, sel_registerName("setTextAlignment:"), 1); // centred
    id controller = get(get(cls("UIViewController"), "alloc"), "init");
    id view = get(controller, "view");
    set(view, "setBackgroundColor:", get(cls("UIColor"), "blueColor"));
    set(view, "addSubview:", label);
    window = framed("UIWindow", screen);
    set(window, "setRootViewController:", controller);
    get(window, "makeKeyAndVisible");
    return 1;
}

int main(int argc, char **argv) {
    get(cls("NSAutoreleasePool"), "new");
    Class delegate = objc_allocateClassPair(objc_getClass("UIResponder"), "TVTestDelegate", 0);
    class_addMethod(delegate, sel_registerName("application:didFinishLaunchingWithOptions:"), (void *)launched, "c@:@@");
    objc_registerClassPair(delegate);
    return UIApplicationMain(argc, argv, 0, string("TVTestDelegate"));
}
