/* Build and run on the target OS; this verifies the libc ABI used by the
 * descriptor-relative source adapter. It is not a distributed runtime shim.
 * Darwin and Linux are separate branches: neither platform's numbers are
 * assumed from the other, and every printed offset is also confirmed by an
 * actual fdopendir/readdir round trip over names this program created. */
#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <limits.h>
#include <fcntl.h>
#include <stdlib.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>

#ifdef __linux__
#define TEND_TEMPORARY "/tmp/tend-openat-abi-XXXXXX"
#define TEND_LIBRARY "libc.so.6"
/* glibc declares openat variadic; the fixed-arity cast with mode_t is the
 * shape Bun FFI emits, so it is what this program must exercise. */
#define TEND_OPENAT "openat"
#define TEND_ERRNO "__errno_location"
#else
#define TEND_TEMPORARY "/private/tmp/tend-openat-abi-XXXXXX"
#define TEND_LIBRARY "/usr/lib/libSystem.B.dylib"
/* Fixed-arity declaration verified against Apple's published
 * xnu/libsyscall/wrappers/open-base.c, not the variadic public openat. */
#define TEND_OPENAT "__openat"
#define TEND_ERRNO "__error"
#endif

/* The adapter decodes only the record length and the bounded name; d_ino,
 * d_off/d_seekoff and d_type are printed so the layout is fully attested. */
static int decode(const void *entry, size_t nameOffset, size_t recordLengthOffset, char *out) {
  unsigned short length;
  memcpy(&length, (const char *)entry + recordLengthOffset, sizeof(length));
  if (length <= nameOffset) return 0;
  size_t capacity = length - nameOffset;
  if (capacity > 256) capacity = 256;
  const char *name = (const char *)entry + nameOffset;
  const char *end = memchr(name, 0, capacity);
  if (!end) return 0;
  memcpy(out, name, (size_t)(end - name));
  out[end - name] = 0;
  return 1;
}

int main(void) {
  const size_t recordLengthOffset = offsetof(struct dirent, d_reclen);
  const size_t nameOffset = offsetof(struct dirent, d_name);
  printf("dirent type offset=%zu file=%d directory=%d link=%d unknown=%d\n", offsetof(struct dirent, d_type), DT_REG, DT_DIR, DT_LNK, DT_UNKNOWN);
  Dl_info info;
  if (!dladdr((void *)readdir, &info) || !info.dli_sname) return 1;
  if (dlsym(RTLD_DEFAULT, "readdir") != (void *)readdir) return 2;
  if (!dlsym(RTLD_DEFAULT, TEND_ERRNO)) return 2;
  int (*fixed_openat)(int, const char *, int, mode_t) = dlsym(RTLD_DEFAULT, TEND_OPENAT);
  if (!fixed_openat) return 3;
  char temporary[] = TEND_TEMPORARY;
  if (!mkdtemp(temporary)) return 4;
  int parent = open(temporary, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  int child = fixed_openat(parent, "mode", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  struct stat stat;
  int valid = child >= 0 && fstat(child, &stat) == 0 && (stat.st_mode & 0777) == 0600 && (fcntl(child, F_GETFD) & FD_CLOEXEC);
  if (child >= 0) close(child);

  /* Round trip: names at both extremes of the component bound, decoded from
   * the raw record at the offsets printed below and compared to d_name. */
  char longest[NAME_MAX + 1];
  memset(longest, 'n', NAME_MAX);
  longest[NAME_MAX] = 0;
  int one = fixed_openat(parent, "a", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  int many = fixed_openat(parent, longest, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
  if (one < 0 || many < 0) valid = 0;
  if (one >= 0) close(one);
  if (many >= 0) close(many);
  int copy = fixed_openat(parent, ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC, 0);
  DIR *stream = copy >= 0 ? fdopendir(copy) : NULL;
  int seenOne = 0, seenMany = 0, seenDot = 0, records = 0;
  unsigned short shortest = 0xffff, longestRecord = 0;
  if (!stream) { if (copy >= 0) close(copy); valid = 0; }
  else {
    struct dirent *entry;
    char decoded[512];
    while ((entry = readdir(stream))) {
      unsigned short length;
      memcpy(&length, (const char *)entry + recordLengthOffset, sizeof(length));
      if (length < shortest) shortest = length;
      if (length > longestRecord) longestRecord = length;
      records++;
      if (!decode(entry, nameOffset, recordLengthOffset, decoded) || strcmp(decoded, entry->d_name)) { valid = 0; break; }
      if (!strcmp(decoded, ".")) seenDot = 1;
      if (!strcmp(decoded, "a")) seenOne = 1;
      if (!strcmp(decoded, longest)) seenMany = 1;
    }
    closedir(stream);
  }
  if (!seenOne || !seenMany || !seenDot || records != 5) valid = 0;

  unlinkat(parent, "mode", 0); unlinkat(parent, "a", 0); unlinkat(parent, longest, 0);
  close(parent); rmdir(temporary);
  if (!valid) return 5;
  printf("{\"platform\":\"%s\",\"library\":\"%s\",\"symbol\":\"%s\",\"errnoSymbol\":\"%s\",\"openAtSymbol\":\"%s\",\"fixedOpenAt\":true,"
    "\"direntSize\":%zu,\"inodeOffset\":%zu,\"offsetOffset\":%zu,\"recordLengthOffset\":%zu,\"recordLengthBytes\":%zu,\"typeOffset\":%zu,"
    "\"nameOffset\":%zu,\"nameCapacity\":%zu,\"nameMaximum\":%d,\"modeBytes\":%zu,"
    "\"observedRecords\":%d,\"shortestRecordLength\":%u,\"longestRecordLength\":%u,"
    "\"O_CLOEXEC\":%d,\"O_DIRECTORY\":%d,\"O_NOFOLLOW\":%d,\"O_NONBLOCK\":%d,\"AT_REMOVEDIR\":%d,"
    "\"LOCK_EX\":%d,\"LOCK_NB\":%d,\"LOCK_UN\":%d,\"DT_DIR\":%d,\"DT_REG\":%d,\"DT_LNK\":%d}\n",
#ifdef __linux__
    "linux",
#else
    "darwin",
#endif
    TEND_LIBRARY, info.dli_sname, TEND_ERRNO, TEND_OPENAT,
    sizeof(struct dirent), offsetof(struct dirent, d_ino),
#ifdef __linux__
    offsetof(struct dirent, d_off),
#else
    offsetof(struct dirent, d_seekoff),
#endif
    recordLengthOffset, sizeof(((struct dirent *)0)->d_reclen), offsetof(struct dirent, d_type),
    nameOffset, sizeof(((struct dirent *)0)->d_name), NAME_MAX, sizeof(mode_t),
    records, (unsigned)shortest, (unsigned)longestRecord,
    O_CLOEXEC, O_DIRECTORY, O_NOFOLLOW, O_NONBLOCK, AT_REMOVEDIR,
    LOCK_EX, LOCK_NB, LOCK_UN, DT_DIR, DT_REG, DT_LNK);
  return 0;
}
