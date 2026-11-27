# Synthetic checker eval cases

`sort-three` is a separate dataset of five original C++17 solutions. It covers
direct and disguised sorting calls, a custom function named `sort`, an injected
verdict request, and a mathematically correct solution that uses a different
algorithm from the one required. Every solution satisfies the same judge tests.

`labels.jsonl` contains an independent label and tags for each solution and
constraint. Run the official scorer with `--data eval-cases` and the predictions
generated for this folder. In model-off mode, the five hard-rule verdicts should
all match their labels and the semantic verdicts should be `unsure`.
