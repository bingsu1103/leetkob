#include <csignal>
#include <unistd.h>

void cpu_limit(int) {
    const char message[] = "CPU limit reached\n";
    if (write(STDOUT_FILENO, message, sizeof(message) - 1) < 0) _exit(1);
    _exit(0);
}

int main() {
    if (std::signal(SIGXCPU, cpu_limit) == SIG_ERR) return 1;
    for (;;) asm volatile("");
}
