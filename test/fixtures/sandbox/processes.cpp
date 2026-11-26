#include <cerrno>
#include <csignal>
#include <iostream>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

int main() {
    std::vector<pid_t> children;
    bool blocked = false;
    for (int attempt = 0; attempt < 24; ++attempt) {
        const pid_t child = fork();
        if (child == 0) {
            pause();
            _exit(0);
        }
        if (child < 0) {
            blocked = errno == EAGAIN;
            break;
        }
        children.push_back(child);
    }
    for (pid_t child : children) kill(child, SIGKILL);
    for (pid_t child : children) waitpid(child, nullptr, 0);
    if (!blocked || children.empty() || children.size() >= 16) return 1;
    std::cout << "process limit reached\n";
}
