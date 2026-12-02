#include <iostream>

int main() {
  int n;
  std::cin >> n;
  int sum = 0;
  for (int i = n; i > 0; --i) sum += i; // Return pass.
  std::cout << sum;
  std::cout << '\n';
}
