#include <cstddef>
#include <fstream>
#include <iostream>

int main() {
    unsigned long long swap_limit;
    unsigned long long memory_limit;
    std::ifstream swap("/sys/fs/cgroup/memory.swap.max");
    std::ifstream memory_max("/sys/fs/cgroup/memory.max");
    if (!(swap >> swap_limit) || swap_limit != 0 ||
        !(memory_max >> memory_limit) || memory_limit != 256ULL * 1024 * 1024) {
        std::cout << "memory or swap limit missing\n";
        return 0;
    }

    constexpr std::size_t bytes = 1024ULL * 1024 * 1024;
    auto* memory = new unsigned char[bytes];
    volatile unsigned char* pages = memory;
    for (std::size_t offset = 0; offset < bytes; offset += 4096) {
        pages[offset] = (offset / 4096) % 251;
    }
    unsigned long long checksum = 0;
    for (std::size_t offset = 0; offset < bytes; offset += 4096) {
        checksum += pages[offset];
    }
    std::cout << checksum << '\n';
    delete[] memory;
}
