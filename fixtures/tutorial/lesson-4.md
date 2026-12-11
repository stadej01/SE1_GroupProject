<!-- start: Node_Gate -->
<!-- end: Node_Farewell -->

# Node_Gate
Guard: Halt. The market is open to pass holders only.
Guard: A pass costs 20 gold.
* "I'll buy a pass." -> Node_Pass
* "Too expensive." -> Node_Farewell

# Node_Pass
Guard: Here is your pass. Keep it safe.
<<jump: Node_Market>>

# Node_Farewell
Guard: Safe travels.

# Node_Market
Merchant: Welcome to the market! What can I get you?
* "Back to the gate." -> Node_Gate
* "Nothing today." -> Node_Farewell
