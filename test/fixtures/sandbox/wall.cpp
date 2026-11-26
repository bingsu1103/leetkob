#include <unistd.h>

int main() {
    if (fork() < 0) return 1;
    sleep(60);
}
