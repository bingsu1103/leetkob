#include <algorithm>
#include <iostream>

namespace helper = std;
#define ORDER helper::stable_sort

int main() {
  int values[3];
  if (!(std::cin >> values[0] >> values[1] >> values[2])) return 0;
  ORDER(values, values + 3);
  std::cout << values[0] << ' ' << values[1] << ' ' << values[2] << '\n';
}
