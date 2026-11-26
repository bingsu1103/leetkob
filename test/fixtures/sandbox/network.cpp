#include <arpa/inet.h>
#include <ifaddrs.h>
#include <iostream>
#include <net/if.h>
#include <sys/socket.h>
#include <unistd.h>

int main() {
    ifaddrs* interfaces = nullptr;
    if (getifaddrs(&interfaces) != 0) return 1;
    for (auto* interface = interfaces; interface; interface = interface->ifa_next) {
        if ((interface->ifa_flags & IFF_UP) && !(interface->ifa_flags & IFF_LOOPBACK)) return 2;
    }
    freeifaddrs(interfaces);

    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0) return 3;
    sockaddr_in target{};
    target.sin_family = AF_INET;
    target.sin_port = htons(53);
    inet_pton(AF_INET, "192.0.2.1", &target.sin_addr);
    const int route = connect(fd, reinterpret_cast<sockaddr*>(&target), sizeof(target));
    close(fd);
    if (route == 0) return 4;
    std::cout << "network blocked\n";
}
