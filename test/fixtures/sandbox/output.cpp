#include <array>
#include <unistd.h>

int main() {
    std::array<char, 4096> chunk;
    chunk.fill('a');
    for (int i = 0; i < 384; ++i) {
        if (write(i % 2 ? STDOUT_FILENO : STDERR_FILENO, chunk.data(), chunk.size()) < 0) return 1;
    }
}
