#include <iostream>

int main() {
  int n;
  std::cin >> n;
  auto formula = [](auto self, int k) -> int { return k ? k + self(self, k - 1) : 0; };
  std::cout << formula(formula, n);
  std::cout << '\n';
}
