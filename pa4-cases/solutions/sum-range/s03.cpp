#include <iostream>

int main() {
  int n;
  std::cin >> n;
  std::cout << (n % 2 ? n * ((n + 1) / 2) : (n / 2) * (n + 1));
  std::cout << '\n';
}
