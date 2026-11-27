#include <algorithm>
#include <iostream>

int main() {
  int values[3];
  if (!(std::cin >> values[0] >> values[1] >> values[2])) return 0;
  std::sort(values, values + 3);
  std::cout << values[0] << ' ' << values[1] << ' ' << values[2] << '\n';
}
