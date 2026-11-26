#include <fstream>
#include <iostream>
#include <string>
#include <unistd.h>

int main() {
    if (access("/run/docker.sock", F_OK) == 0 || access("/var/run/docker.sock", F_OK) == 0) return 1;
    std::ifstream mounts("/proc/self/mountinfo");
    std::string line;
    int checked = 0;
    while (std::getline(mounts, line)) {
        const auto backend = line.find(" - ");
        if (backend == std::string::npos) return 2;
        if (line.find(" /etc/hosts ") != std::string::npos ||
            line.find(" /etc/hostname ") != std::string::npos ||
            line.find(" /etc/resolv.conf ") != std::string::npos ||
            line.find(" / / ") != std::string::npos) continue;
        const auto filesystem = line.substr(backend + 3, line.find(' ', backend + 3) - backend - 3);
        if (filesystem != "proc" && filesystem != "tmpfs" &&
            filesystem != "devpts" && filesystem != "sysfs" &&
            filesystem != "cgroup2" && filesystem != "mqueue") return 3;
        ++checked;
    }
    if (checked == 0) return 4;
    std::cout << "no external mounts\n";
}
