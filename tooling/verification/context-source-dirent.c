/* Build and run on the target OS; this verifies the libc ABI used by the
 * descriptor-relative source adapter. It is not a distributed runtime shim. */
#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <stddef.h>
#include <stdio.h>
#include <limits.h>
#include <fcntl.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>

int main(void) {
  printf("dirent type offset=%zu file=%d directory=%d link=%d unknown=%d\n", offsetof(struct dirent, d_type), DT_REG, DT_DIR, DT_LNK, DT_UNKNOWN);
  Dl_info info;
  if (!dladdr((void *)readdir, &info) || !info.dli_sname) return 1;
  if (dlsym(RTLD_DEFAULT, "readdir") != (void *)readdir) return 2;
  /* Fixed-arity declaration verified against Apple's published
   * xnu/libsyscall/wrappers/open-base.c, not the variadic public openat. */
  int (*fixed_openat)(int, const char *, int, mode_t) = dlsym(RTLD_DEFAULT, "__openat");
  if (!fixed_openat) return 3;
  char temporary[] = "/private/tmp/tend-openat-abi-XXXXXX";
  if (!mkdtemp(temporary)) return 4;
  int parent = open(temporary, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  int child = fixed_openat(parent, "mode", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  struct stat stat;
  int valid = child >= 0 && fstat(child, &stat) == 0 && (stat.st_mode & 0777) == 0600 && (fcntl(child, F_GETFD) & FD_CLOEXEC);
  if (child >= 0) close(child);
  unlinkat(parent, "mode", 0); close(parent); rmdir(temporary);
  if (!valid) return 5;
  printf("{\"symbol\":\"%s\",\"recordLengthOffset\":%zu,\"recordLengthBytes\":%zu,\"nameOffset\":%zu,\"nameCapacity\":%zu,\"nameMaximum\":%d,\"modeBytes\":%zu,\"fixedOpenAt\":true}\n",
    info.dli_sname, offsetof(struct dirent, d_reclen),
    sizeof(((struct dirent *)0)->d_reclen), offsetof(struct dirent, d_name),
    sizeof(((struct dirent *)0)->d_name), NAME_MAX, sizeof(mode_t));
  return 0;
}
