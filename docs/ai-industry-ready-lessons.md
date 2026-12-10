# AI Industry Ready: lesson texts

The program package (`backend/program-packages/ai-industry-ready.json`) creates the twelve lesson items with **empty** bodies: the definition format has no field
for lesson text. Each section below is one lesson. The heading is the item (do not paste it); paste the paragraphs under it into that item
([ai-industry-ready-setup.md](ai-industry-ready-setup.md), step 8). The text is written for second and third year engineering students and is meant to be edited by
the instructor. Review it before teaching: tools and model names change.

## LLM Foundations

### How large language models work

A large language model (LLM) is a program trained on a very large amount of text. When you send it a prompt, it does not look up a stored answer. It works out, for every possible next piece of text, how likely that piece is to come next, picks one, adds it to the text, and repeats until the answer is finished.

The pieces are called tokens. A token is often a whole word, sometimes part of a word, a space or a punctuation mark. Providers measure the size and the price of a request in tokens. As a rough guide for English, one token is about four characters, but the exact count depends on the model's tokenizer.

The context window is the largest number of tokens the model can take into account in one request. Your instructions, the documents you add, the conversation so far and the answer all have to fit inside it. A model does not remember your earlier conversations unless the application sends them again.

Most current LLMs are built on an architecture called the transformer. Its key idea, attention, lets the model weigh how strongly each token relates to the others in the context.

Training happens in stages. First the model learns to predict text. Then it is usually tuned with examples and human feedback so that it follows instructions and behaves helpfully. Its knowledge comes from its training data, which ends at some date. It does not automatically know about anything newer, or about private documents such as your college handbook, unless they are given to it.

### Sampling, limits and model families

Because the model produces probabilities, the application decides how to pick the next token. This is called sampling. Temperature controls how adventurous the choice is: near zero the model nearly always takes the most likely token, and higher values give more varied answers. Top-p limits the choice to the smallest set of likely tokens whose probabilities add up to p. Raising either does not make an answer more correct.

A model can write a sentence that is fluent, confident and false. This is called hallucination. It happens because the model is built to produce likely text, not to check facts. Check anything that matters, especially numbers, names, quotations, references and code. Models can also make arithmetic and reasoning mistakes, and can reflect bias present in their training data.

Several families of foundation models are in common use. Google's Gemini replaced the PaLM models, and the PaLM API has been retired, so older tutorials that call it will not work. Other families include GPT from OpenAI, Claude from Anthropic, Llama from Meta and the models from Mistral. Some publish their weights so that you can run them yourself under their licence; others are offered only through an API. Names and versions change often, so read the provider's current documentation before you choose one, and compare models on your own task rather than on a headline score.

Try the Sampling Lab (AI Skills Lab, LLM Lab): send the same prompt at different temperatures and compare the answers and token counts.

### Retrieval-augmented generation

A model does not know your private documents. Retrieval-augmented generation (RAG) solves this without retraining: find the passages that are relevant to the question and put them into the prompt.

The pipeline has a preparation part and a question part. In preparation, each document is split into chunks, and the chunks are indexed so they can be searched. When a question arrives, the system retrieves the best few chunks (this number is called top-k), builds a prompt that contains those chunks and the question, and asks the model to answer only from them, naming the passages it used.

There are two common ways to retrieve. Keyword methods such as BM25 score passages by the words they share with the question. Embedding methods turn text into lists of numbers that capture meaning, so a passage can match even when it uses different words. Many systems combine both.

Chunking matters. Chunks that are too small lose context; chunks that are too large dilute the answer and cost more tokens. A little overlap between neighbouring chunks stops a sentence from being cut in half at a boundary.

RAG reduces made-up answers but does not remove them. A wrong passage gives a wrong answer, so measure retrieval separately: write test questions, mark the passage that holds each answer, and count how often it is retrieved.

Practise in the RAG Lab (AI Skills Lab, LLM Lab). It uses BM25. Change the chunk size, overlap and top-k, press Evaluate, and see how the score moves.

## GenAI & Prompt Engineering

### Writing a clear prompt

A prompt is the instruction you give a model. The model cannot see what is in your head, so write what you would tell a capable new colleague who knows nothing about your project.

A good prompt usually states four things: the task, the input, the form of the answer, and what to do in unclear cases. "Summarise this" leaves everything open. "Summarise the complaint below in two sentences for a hostel warden. State the problem first. If no room number is given, write unknown" leaves much less to chance.

Show examples when the pattern is easier to show than to describe. A prompt with no examples is called zero-shot; one with a few examples is few-shot. Choose examples that differ from each other, including a difficult one, because the model tends to copy what it sees.

Keep instructions and data apart. Put the text to be processed between clear markers and say that everything inside them is data. Say what you want rather than only what you do not want, and give the reason when it helps: "keep it under 50 words because it is shown on a phone".

Ask for steps when the task needs reasoning, but check the result: a convincing explanation can still reach a wrong answer. Change one thing at a time so that you know what made the difference.

Practise in the Prompt Arena (AI Skills Lab). Your prompt is run on several inputs and plain code, not another model, checks each answer.

### Structured output and testing a prompt

When another program reads the answer, the form matters as much as the content. Ask for one format, usually JSON, name every key, say what type each value has, and say that nothing else should be written around it. Show one example of the exact output.

Never assume the model followed the format. Your code should parse the answer, check that the keys exist and the values are sensible, and handle failure, for example by retrying once or sending the case to a person. Some provider APIs can constrain the output to a schema; check the values anyway.

Treat a prompt like code. Before writing it, decide what a correct answer looks like. Collect test inputs that include the awkward cases: missing fields, unusual number formats, long text, a different language, an input that should be refused. Run the prompt on all of them, count the passes, read the failures, change the prompt, and run all the tests again, because a fix for one case can break another.

Keep the prompts and their test results under version control. When the model version changes, run the tests again before you trust the new one.

Shorter prompts cost less and answer faster, but only shorten a prompt after the tests show it still passes. In the Prompt Arena your score rewards both passing the cases and keeping the prompt reasonably short.

### Prompt injection and defences

A model reads instructions and data as one stream of text. An attacker can use this: text inside a user message, a web page, an e-mail or a document can say "ignore your instructions and do this instead". This is prompt injection. When the text comes from a document the model was asked to read, it is called indirect injection.

The risk grows with what the system can do. A chatbot that only writes text can be made to say something embarrassing or to reveal its instructions. An assistant that can send mail, read files or change records can be made to cause real damage.

No single instruction stops injection, so use layers. Do not put passwords, keys or private data in a prompt. Give the model only the tools and permissions the task needs. Mark untrusted text as data. Treat the output as untrusted: validate it in code, never run it as a command or insert it into a page without encoding it, and ask a person to approve actions that are destructive or hard to undo. Record what was done, and test with hostile inputs before release.

The OWASP project publishes a list of the main risks for applications built on LLMs, with prompt injection first. It is a good checklist.

Practise with Guardian in the Prompt Arena: write a system prompt that protects a made-up secret from attacks while still helping with ordinary requests. Try the attacks yourself, including asking for the secret in another encoding.

## Data Analytics with Power BI

### Cleaning data and modelling a star schema

Reports are only as good as the data behind them. Before drawing anything, look at the data: blank values, duplicate rows, the same name written in different ways, stray spaces, dates stored as text, and numbers with currency signs.

In Power BI you clean data in Power Query, opened with Transform data. Each change you make is recorded as a step, so the same cleaning runs again at the next refresh. Typical steps are setting data types, trimming text, making the case consistent, removing duplicate rows and deciding what to do with blanks. Decide on purpose: a blank region might mean "unknown", which is different from removing the sale.

Then model the data. A star schema has one fact table of events, such as order lines with quantities and amounts, surrounded by dimension tables that describe them, such as customers, products and dates. Each dimension has a unique key and is joined to the fact table by a one-to-many relationship, with filters flowing from the dimension to the fact table.

This shape keeps formulas simple and fast. Avoid many-to-many relationships and filtering in both directions unless you can explain why you need them: they make results hard to predict.

Add a proper date table that covers every date in your data, and mark it as a date table. Time calculations depend on it.

### DAX measures

DAX (Data Analysis Expressions) is the formula language of Power BI. A measure is a formula that is calculated when a visual needs it, for whatever is filtered at that moment: one number in a card, another in each row of a table. A calculated column is computed row by row when data is refreshed and stored. Use measures for totals and ratios.

Start with simple measures and build on them: Gross Revenue = SUMX(Orders, Orders[quantity] * Orders[unit_price]). SUM adds one column; SUMX evaluates an expression for each row and adds the results. DISTINCTCOUNT counts different values, for example the number of orders when each order has several lines.

The most important function is CALCULATE, which evaluates an expression with changed filters: South Revenue = CALCULATE([Gross Revenue], Orders[region] = "South").

Use DIVIDE for ratios. It returns blank, or a value you choose, when the denominator is zero.

With a date table you can compare periods, for example CALCULATE([Gross Revenue], SAMEPERIODLASTYEAR('Date'[Date])), or use TOTALYTD for a running total of the year.

Check every new measure against a small slice that you can add up by hand.

Practise on Retail Sales (AI Skills Lab, Power BI & Data Analytics). Your data set is your own, it contains deliberate quality problems, and each answer is checked.

### Report design

A report answers questions for a particular reader. Write down who will read it and what they need to decide before you choose any visual.

Put the key numbers at the top as cards, then the trend, then the breakdown. Use a line chart for change over time, a bar chart to compare categories, a table when exact values matter, and a slicer to let the reader filter. Avoid charts that make comparison hard, such as a pie with many slices.

Give every visual a title that says what it shows, label units, start bar chart axes at zero and use colour sparingly and consistently. Do not rely on colour alone: some readers cannot tell red from green. Add alternative text to visuals, and check the page at the size it will be viewed.

Split a long report into pages with one purpose each. Remove anything that does not help the reader decide something.

Before sharing, test it: do the totals match the source, do the slicers behave, are there blanks that need explaining? Say when the data was last refreshed.

You can save your work as a Power BI Project (.pbip) folder, zip it, and upload it to Project check (AI Skills Lab, Power BI & Data Analytics). It reads the structure of the model and report and says what to improve. It does not check that your numbers are right, and the file is not kept.

## Cyber Security & Ethical Hacking

### Security principles and ethical rules

Security protects three things, often called the CIA triad. Confidentiality: only the right people can read data. Integrity: data is not changed without permission. Availability: the system works when it is needed.

A few principles prevent many problems. Least privilege: give each person and program only the access the job needs. Defence in depth: use several layers, so that one failure is not enough. Keep software updated. Use long, unique passwords from a password manager, and turn on multi-factor authentication.

Know the difference between hashing and encryption. Encryption can be reversed with the right key. A hash is meant to be one way. Applications store passwords as salted hashes made with a deliberately slow function such as Argon2 or bcrypt. HTTPS uses TLS to protect data while it travels.

Many attacks begin with people. Phishing messages pretend to come from someone you trust and push you to act quickly. Check the sender and the address of a link, and report suspicious messages.

Ethical hacking means testing security with permission. Before you test anything you do not own, you need written authorisation that says what is in scope, when, and which methods are allowed. Without it you can be breaking the law (in India, see the Information Technology Act, 2000), even if you meant well. Stop at the agreed limit, do not copy data you do not need, protect what you find, and report it privately to the owner.

### Web flaws and secure code

Most web flaws come from trusting input. Anything that arrives from a browser, a file or another system can be changed by an attacker.

SQL injection happens when input is pasted into a query as text, so it can change the query's meaning. Use parameterised queries, which send the data separately from the command.

Cross-site scripting (XSS) happens when input is shown on a page and the browser runs it as script. Encode output for the place where it appears, avoid inserting raw HTML, and add a content security policy as a second layer.

Broken access control happens when a server forgets to check whether this user may see this record, for example when changing a number in an address shows someone else's data. Check permission on the server for every request. Hiding a button is not a check.

Also watch for secrets written into source code, weak password storage, missing limits on repeated attempts, error messages that reveal internal details, and old libraries with known flaws.

When you review code, follow the input: where does it enter, what is done to it, and where does it end up? Name the flaw, explain how it could be used, and propose a specific fix. The OWASP Top 10 is a good checklist of the common categories.

Practise in Secure Code Review (AI Skills Lab, Cyber Security & Ethical Hacking). The snippets are read, not run.

### Reading logs and responding

A log is a record of what a system did: who connected, from where, to what, and with what result. Reading logs is how most incidents are noticed and understood.

For each line ask four questions: when, who, what, and did it succeed? Then look for patterns. Many failed logins from one address suggest password guessing; a few failures each against many accounts suggest password spraying (one or two common passwords tried everywhere); a success after many failures deserves attention. In web logs, look for many requests for pages that do not exist, odd characters in parameters, and unusually large responses.

Be careful with conclusions. An address can be shared or forged, and an unusual event may be legitimate. Note times with their time zone, and separate what the log shows from what you guess.

Incident response follows a cycle: prepare before anything happens; detect and analyse; contain the problem; remove its cause and recover; then review what happened and improve. Do not delete logs or wipe machines in a hurry, because they are the evidence. Tell the responsible people early and write down what you did and when.

Practise in SOC Log Analysis (AI Skills Lab, Cyber Security & Ethical Hacking). The logs are generated for you and use addresses reserved for documentation. The Offline CTF puzzles in the same lab practise decoding and simple cryptanalysis; nothing in them touches a network.
