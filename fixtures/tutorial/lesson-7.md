<!-- start: Node_Gate -->
<!-- end: Node_Farewell -->
[var: global integer gold = 30]
[var: global boolean has_pass = false]

# Node_Gate
Guard: Halt. The market is open to pass holders only.
[if has_pass == true] <<jump: Node_Market>>
Guard: A pass costs 20 gold.
* [if gold >= 20] "I'll buy a pass." -> Node_Pass
[effect: gold -= 20]
* "Too expensive." -> Node_Farewell

# Node_Pass
[set: has_pass = true]
Guard: Here is your pass. Keep it safe.
<<jump: Node_Market>>

# Node_Farewell
Guard: Safe travels.

# Node_Market
Merchant: Welcome to the market! What can I get you?
* [if gold >= 10] "An apple, please." -> Node_Market
[effect: gold -= 10]
* "Back to the gate." -> Node_Gate
* "Nothing today." -> Node_Farewell
