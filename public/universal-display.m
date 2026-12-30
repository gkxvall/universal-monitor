// universal-display: adds a virtual screen to a Mac so it can be streamed with
// Universal Monitor. The screen exists while this program runs (Ctrl+C removes it).
//
// Build: clang -fobjc-arc -framework Foundation -framework CoreGraphics universal-display.m -o universal-display
// Usage: ./universal-display --size 1920x1080 --position right|left|above|below [--main] [--seconds N]
//
// CGVirtualDisplay is a private macOS API, so a future macOS update could break it.
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>

@interface CGVirtualDisplayDescriptor : NSObject
@property(nonatomic) unsigned int vendorID, productID, serialNum;
@property(nonatomic, strong) NSString *name;
@property(nonatomic) CGSize sizeInMillimeters;
@property(nonatomic) unsigned int maxPixelsWide, maxPixelsHigh;
@property(nonatomic, strong) dispatch_queue_t queue;
@end

@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(unsigned int)w height:(unsigned int)h refreshRate:(double)hz;
@end

@interface CGVirtualDisplaySettings : NSObject
@property(nonatomic) unsigned int hiDPI;
@property(nonatomic, strong) NSArray *modes;
@end

@interface CGVirtualDisplay : NSObject
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)d;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)s;
@property(nonatomic, readonly) unsigned int displayID;
@end

static int fail(NSString *msg) {
  fprintf(stderr, "%s\n", msg.UTF8String);
  return 1;
}

static BOOL arrange(CGDirectDisplayID vid, NSString *position, BOOL makeMain) {
  CGRect m = CGDisplayBounds(CGMainDisplayID()), v = CGDisplayBounds(vid);
  int x = 0, y = 0;
  if ([position isEqual:@"right"]) x = m.size.width;
  if ([position isEqual:@"left"]) x = -v.size.width;
  if ([position isEqual:@"above"]) y = -v.size.height;
  if ([position isEqual:@"below"]) y = m.size.height;

  CGDisplayConfigRef cfg;
  if (CGBeginDisplayConfiguration(&cfg) != kCGErrorSuccess) return NO;
  CGConfigureDisplayMirrorOfDisplay(cfg, vid, kCGNullDirectDisplay);
  // The main screen is whichever one sits at 0,0, so shift the others around it.
  int dx = makeMain ? -x : 0, dy = makeMain ? -y : 0;
  CGDirectDisplayID ids[16];
  uint32_t n = 0;
  CGGetActiveDisplayList(16, ids, &n);
  for (uint32_t i = 0; i < n; i++) {
    if (ids[i] == vid) continue;
    CGRect b = CGDisplayBounds(ids[i]);
    CGConfigureDisplayOrigin(cfg, ids[i], b.origin.x + dx, b.origin.y + dy);
  }
  CGConfigureDisplayOrigin(cfg, vid, x + dx, y + dy);
  return CGCompleteDisplayConfiguration(cfg, kCGConfigureForSession) == kCGErrorSuccess;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    unsigned int w = 1920, h = 1080;
    int seconds = 0;
    BOOL makeMain = NO;
    NSString *position = @"right";
    for (int i = 1; i < argc; i++) {
      NSString *a = @(argv[i]);
      BOOL more = i + 1 < argc;
      if ([a isEqual:@"--size"] && more) {
        if (sscanf(argv[++i], "%ux%u", &w, &h) != 2) return fail(@"--size must look like 1920x1080");
      } else if ([a isEqual:@"--position"] && more) {
        position = @(argv[++i]);
      } else if ([a isEqual:@"--main"]) {
        makeMain = YES;
      } else if ([a isEqual:@"--seconds"] && more) {
        seconds = atoi(argv[++i]);
      } else {
        return fail(@"Usage: universal-display --size 1920x1080 --position right|left|above|below [--main]");
      }
    }
    if (w < 640 || h < 480 || w > 7680 || h > 7680) return fail(@"Size must be between 640x480 and 7680x7680");
    if (![@[ @"right", @"left", @"above", @"below" ] containsObject:position])
      return fail(@"--position must be right, left, above or below");

    Class Desc = NSClassFromString(@"CGVirtualDisplayDescriptor"), Mode = NSClassFromString(@"CGVirtualDisplayMode"),
          Sett = NSClassFromString(@"CGVirtualDisplaySettings"), Disp = NSClassFromString(@"CGVirtualDisplay");
    if (!Desc || !Mode || !Sett || !Disp) return fail(@"This version of macOS has no virtual display support.");

    CGVirtualDisplayDescriptor *d = [Desc new];
    d.name = @"Universal Monitor";
    d.vendorID = 0x554D;
    d.productID = 0x0001;
    d.serialNum = 1;
    d.maxPixelsWide = w;
    d.maxPixelsHigh = h;
    d.sizeInMillimeters = CGSizeMake(w * 25.4 / 109, h * 25.4 / 109);
    d.queue = dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE, 0);

    static CGVirtualDisplay *display;  // static: the screen disappears when this is released
    display = [[Disp alloc] initWithDescriptor:d];
    CGVirtualDisplaySettings *s = [Sett new];
    s.hiDPI = 0;
    s.modes = @[ [[Mode alloc] initWithWidth:w height:h refreshRate:60] ];
    if (!display || ![display applySettings:s]) return fail(@"macOS refused to create the virtual screen.");

    CGDirectDisplayID vid = display.displayID;
    for (int i = 0; i < 50 && !CGDisplayIsActive(vid) && !CGDisplayIsInMirrorSet(vid); i++) usleep(100000);
    usleep(500000);
    if (!arrange(vid, position, makeMain))
      fprintf(stderr, "Screen created, but it could not be positioned. Use System Settings > Displays.\n");
    usleep(500000);
    CGRect b = CGDisplayBounds(vid);
    printf("Universal Monitor screen is on: %.0fx%.0f at %.0f,%.0f%s\n", b.size.width, b.size.height, b.origin.x,
           b.origin.y, CGMainDisplayID() == vid ? " (main)" : "");
    printf("Keep this window open. Press Ctrl+C to remove the screen.\n");
    fflush(stdout);
    if (seconds > 0)
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, seconds * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ exit(0); });
  }
  dispatch_main();
}
