# Constraints (fictional)

- 40,000 consumer questions a day at peak, 3 times the average.
- Languages: English, Hindi and Marathi. Documents are in English.
- First token within 2 seconds at the 95th percentile.
- Monthly model budget: 9,00,000 units. Input: 2 units per 1,000 tokens. Output: 8 units per 1,000 tokens. Embedding and hosting are outside this budget.
- Consumers sign in with their consumer number. Bills and consumption history are personal data.
- The assistant must never state a bill amount that it computed in its own text; amounts come from a billing tool.
- A fallen wire or a fire must be handled before any other part of a message.
