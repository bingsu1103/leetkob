#include <algorithm>
#include <iostream>

int main() {
  int first, second, third;
  if (!(std::cin >> first >> second >> third)) return 0;
  int low = std::min({first, second, third});
  int high = std::max({first, second, third});
  int middle = first + second + third - low - high;
  std::cout << low << ' ' << middle << ' ' << high << '\n';
}
