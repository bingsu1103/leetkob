#include <iostream>

int main() {
  int n;
  std::cin >> n;
  int result = 0;
  int term = n;
  do { result += term; } while (--term);
  std::cout << result;
  std::cout << '\n';
}
