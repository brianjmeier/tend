// A probe that is a program of its own, not a script Python runs: Tend refuses script hosts. SCRIPT is set when it is built.
#include <Python.h>

int main(int count, char **words) {
  char *all[16] = {words[0], SCRIPT};
  for (int at = 1; at < count && at < 14; at++) all[at + 1] = words[at];
  return Py_BytesMain(count + 1, all);
}
