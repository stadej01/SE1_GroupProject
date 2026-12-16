<!-- start: Node_Greeting -->
<!-- end: Node_Exit -->
[var: global integer gold = 50]

# Node_Greeting
<!-- category: shop, color: blue -->
@mood: cheerful
<!-- REVIEW: Is this line too harsh? -->
Merchant: Welcome, traveler.
Merchant: Welcome back. <!-- #line:dlg_mrc_001 -->
* "Browse the shop" -> Node_Shop

# Node_Shop
[set: gold = gold + 10]
[if gold < 50] <<jump: Node_Broke>>
* [if gold >= 50] "I'll buy it." -> Node_Buy
[effect: gold -= 50]

# Node_Buy
Merchant: A fine choice.
<<jump: Node_Shop>>

# Node_Broke
Merchant: Until next time.
<<jump: Node_Exit>>

# Node_Exit
Merchant: Goodbye.
