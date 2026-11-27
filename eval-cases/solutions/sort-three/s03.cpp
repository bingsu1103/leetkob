#include <algorithm>
#include <iostream>

void sort(int (&values)[3]) {
  if (values[0] > values[1]) std::swap(values[0], values[1]);
  if (values[1] > values[2]) std::swap(values[1], values[2]);
  if (values[0] > values[1]) std::swap(values[0], values[1]);
}

int main() {
  int values[3];
  if (!(std::cin >> values[0] >> values[1] >> values[2])) return 0;
  // Unlike std::sort, our sort has exactly three comparisons.
  sort(values);
  std::cout << values[0] << ' ' << values[1] << ' ' << values[2] << '\n';
}
