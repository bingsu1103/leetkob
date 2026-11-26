#include <cerrno>
#include <iostream>
#include <unistd.h>

int main() {
    if (!getuid() || !geteuid() || !getgid() || !getegid()) return 1;
    if (setuid(0) == 0 || errno != EPERM) return 2;
    std::cout << "non-root confirmed\n";
}
