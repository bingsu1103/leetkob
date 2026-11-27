# Sort three values

Read three integers between −1000 and 1000, inclusive, and print them in
nondecreasing order, separated by single spaces and followed by a newline.
The values may be equal.

Use the following compare-and-swap sequence on positions numbered from 1.

1. Compare positions 1 and 2 and swap their values if they are out of order.
2. Do the same for positions 2 and 3.
3. Do the same for positions 1 and 2 again.

The comparison in each step must run even if its pair is already ordered. A
helper may implement an individual compare-and-swap and swap two values.
