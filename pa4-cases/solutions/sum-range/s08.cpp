#include <iostream>

int main() {
  int n;
  std::cin >> n;
  int closedForm = 0;
  for (int i = 1; i <= n; ++i) closedForm += i;
  std::cout << closedForm;
  std::cout << '\n';
}
