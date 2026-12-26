#include <stdbool.h>

extern void tend_sending_paused(bool paused);
extern void tend_surface_boot(void (*sendingPaused)(bool));
extern char *tend_surface(const char *request);
extern void tend_register_surface(char *(*surface)(const char *));

// Runs before Tauri starts UIKit, so the surface hears the launch that may carry a tapped push or the widget's link.
__attribute__((constructor)) static void tend_surface_start(void) {
  tend_register_surface(tend_surface);
  tend_surface_boot(tend_sending_paused);
}
