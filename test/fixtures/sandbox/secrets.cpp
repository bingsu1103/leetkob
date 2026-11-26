#if __has_include("/.env") || __has_include("/work/.env") || \
    __has_include("/app/.env") || __has_include("/run/secrets/MODEL_API_KEY") || \
    __has_include("leetkob-secret-canary.h")
#error secret visible to the compiler
#endif

#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>

int main() {
    if (std::getenv("MODEL_API_KEY") || std::getenv("HTTP_PROXY") ||
        std::getenv("DOCKER_HOST") || std::getenv("CPATH")) return 1;
    std::ifstream environment("/proc/1/environ");
    std::string contents((std::istreambuf_iterator<char>(environment)), {});
    if (contents.find("leetkob-fake-secret") != std::string::npos) return 2;
    std::cout << "secrets absent\n";
}
