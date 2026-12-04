<!-- start: Node_Merchant_Greeting -->
<!-- end: Node_Exit -->
[var: global integer gold = 70]
[var: global integer talk_count = 0]
[var: global boolean visited_merchant = false]
[var: global boolean has_stolen_amulet = false]

# Node_Merchant_Greeting
<!-- category: shop, color: blue -->

Merchant: Ah, welcome back, traveler!

[set: visited_merchant = true]
[set: talk_count = talk_count + 1]

Merchant: I've been organizing my stock all morning.

[if talk_count > 3] <<jump: Node_Merchant_Annoyed>>

Merchant: What can I do for you today?

* [if gold >= 50] "I'll buy the enchanted dagger (50 Gold)." -> Node_Buy_Dagger
* [if has_stolen_amulet == true] "I found your missing amulet!" -> Node_Hand_In_Quest
* "Just browsing your wares." -> Node_Browse_Shop
* "I must be going." -> Node_Exit

# Node_Merchant_Annoyed
<!-- category: shop, color: red -->
Merchant: You again? Buy something or leave.
<<jump: Node_Exit>>

# Node_Buy_Dagger
<!-- category: shop, color: green -->
[set: gold = gold - 50]
Merchant: A fine choice. Anything else?
* "Let me look around more." -> Node_Browse_Shop
* "That's all." -> Node_Exit

# Node_Hand_In_Quest
<!-- category: quest, color: purple -->
Merchant: My amulet! You have my thanks.
<<jump: Node_Merchant_Greeting>>

# Node_Browse_Shop
<!-- category: shop, color: blue -->
Merchant: Take your time.
* "Actually, let me talk to you." -> Node_Merchant_Greeting
* "Keep browsing." -> Node_Browse_Shop

# Node_Exit
Merchant: Safe travels.
