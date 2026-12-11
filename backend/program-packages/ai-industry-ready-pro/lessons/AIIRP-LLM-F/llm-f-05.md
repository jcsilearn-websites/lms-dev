---

id: llm-f-05
title: The model landscape and lineage, including PaLM
minutes: 60
prerequisites:

- How models are trained

outcomes:

- Describe the line from PaLM and PaLM 2 to Gemini with dates
- Explain what the PaLM API retirement means for code and students today
- Compare open-weights and closed models on control, cost and obligations
- Evaluate model options against the requirements of a use case

---

## Core explanation

### PaLM and PaLM 2, how they led to Gemini

**PaLM** (Pathways Language Model) was described by Google in a paper first posted on 5 April 2022. It was a decoder-only transformer with 540 billion parameters, trained on 6,144 TPU v4 chips using **Pathways**, a system for spreading training across many accelerators. It was notable for its scale and its results on language and reasoning benchmarks.

**PaLM 2** was announced on 10 May 2023 at Google I/O. It came in four sizes (Gecko, Otter, Bison and Unicorn, from smallest to largest), with better multilingual, reasoning and coding ability, and powered features in Bard, Google Workspace and the PaLM API. In the same announcement Google said it was already training a successor called Gemini.

**Gemini** was announced on 6 December 2023 as a model built from the start to be **multimodal** (handling text, code, audio, images and video), in three sizes: Ultra, Pro and Nano. On 8 February 2024 Google renamed its chat assistant Bard to Gemini. So "Gemini" names both a model family and a product.

The line to remember is: PaLM (2022), PaLM 2 (2023), Gemini (announced December 2023). Gemini is a successor, not PaLM under a new name.

### The PaLM API retirement and what students use today

The **PaLM API** was Google's developer interface to these models. The Google AI developer service decommissioned it on 15 August 2024: PaLM models could no longer be used in prompts, tuned or run. On Google Cloud's Vertex AI platform, the `text-bison` and `chat-bison` models, released in May 2023, are listed as retired on 21 April 2025. Two lessons follow:

- Old tutorials that call the PaLM client or `text-bison` will not run. Treat them as history.
- **Model lifecycles are short.** As of December 2026, Google Cloud's model lifecycle page already lists retirement dates for several Gemini versions. Put the model name in configuration, not scattered through code, and keep a test set so you can check a replacement.

Today a student typically uses the **Gemini API** through Google AI Studio and the Google GenAI SDK, or Gemini on Google Cloud for enterprise setups. The concepts you learn here (tokens, sampling, grounding) carry over from the PaLM era. The current model names do change, so check the provider's models page before you start.

### GPT, Claude, Llama, Mistral and Gemini families

A **model family** is a set of related models from one developer, usually offered in sizes that trade capability against speed and price. As of December 2026:

| Family  | Developer  | Typical access                   |
| ------- | ---------- | -------------------------------- |
| GPT     | OpenAI     | Hosted API; gpt-oss open weights |
| Claude  | Anthropic  | Hosted API                       |
| Gemini  | Google     | Hosted API; Gemma open models    |
| Llama   | Meta       | Downloadable weights             |
| Mistral | Mistral AI | Hosted and open weights          |

Details worth knowing: OpenAI released the **gpt-oss** weights under the Apache 2.0 licence in August 2025. Llama 4 is distributed under Meta's own community licence, which has conditions such as a separate licence request above 700 million monthly active users. Meta also has a newer **Muse** model line, which its developer site now features. Anthropic offers several tiers (for example Opus, Sonnet and Haiku). Version names move quickly, so learn the families and read the live model page for names, limits and prices.

### Open-weights versus closed models and how to choose

A **closed** model is available only through a provider's service: you send data to it and cannot download the weights. An **open-weight** model lets you download the parameters and run them yourself or through a host of your choice. Open weights is **not** the same as open source: the Open Source Initiative's definition of open source AI also requires information about the training data and the code used to train and run the system. Check each licence for permitted uses.

| Question                 | Closed hosted model    | Open-weight model  |
| ------------------------ | ---------------------- | ------------------ |
| Who runs it              | Provider               | You or a host      |
| Data leaves your network | Yes                    | No, if self-hosted |
| Upfront effort           | Low                    | High               |
| Version control          | Provider may retire it | You keep the file  |
| Cost pattern             | Per token              | Hardware and staff |

Choose by requirements, not by leaderboard. Ask about quality on **your** tasks; data protection and location rules (in India, consider the DPDP Act); latency; cost at expected volume; context and tool support; licence; and how hard it is to switch.

## Worked example

A fictional college, Nilgiri Institute, wants to answer student fee questions. Scores are 1 (poor) to 5 (good), weights sum to 100, and the numbers are the team's own judgements after testing, not published benchmarks.

| Criterion      | Weight | Hosted | Self-hosted open weights |
| -------------- | ------ | ------ | ------------------------ |
| Answer quality | 40     | 5      | 3                        |
| Data control   | 30     | 2      | 5                        |
| Cost at volume | 15     | 3      | 3                        |
| Effort to run  | 15     | 5      | 2                        |

Weighted score: hosted = (40x5 + 30x2 + 15x3 + 15x5) / 100 = 3.80. Self-hosted = (40x3 + 30x5 + 15x3 + 15x2) / 100 = 3.45. The hosted option scores higher. Now add the college's policy: student records must not leave campus. A **hard requirement** is a gate, not a weighted criterion: it removes the hosted option for any question that includes records. A team might use the self-hosted model for records and a hosted one for public information.

## Common mistakes

- Saying "PaLM is Google's latest model". It has been succeeded by Gemini and its API is retired.
- Calling every downloadable model "open source".
- Picking by public benchmark scores without testing your own tasks.
- Hard-coding a model name and discovering its retirement from a production error.

## How this is done in industry

Teams keep a small **evaluation set** of real questions with expected answers and run it whenever they consider a new model. Applications call an internal wrapper so the provider can be swapped, and logs record the model id with every answer. A common failure pattern is a forced migration with no test set: the replacement model formats output differently, a parser breaks, and nobody can tell whether quality dropped. Legal and security teams check data processing terms and licences before launch.

## Check yourself

1. Put PaLM 2, Gemini and PaLM in order of announcement.
2. Why does a 2023 PaLM tutorial fail now?
3. Give one difference between open weights and open source AI.
4. Why can the option with the higher weighted score still lose?

### Answers

1. PaLM (2022), PaLM 2 (May 2023), Gemini (December 2023).
2. The PaLM API was decommissioned, so its calls are no longer served.
3. Open source AI also requires information about the training data and the code, not only the weights.
4. A hard requirement such as data residency removes an option before scores matter.

## Do this now

Write a five-line requirements list for a hostel complaint classifier, mark which are hard requirements, and shortlist two families. You know it worked when every hard requirement has a yes or no for each option.

## Practise it

Use the module quiz. In the LLM and PaLM Foundation assignment, justify your model choice with a table like the one above.

## Further study

- Chowdhery and others, [PaLM: Scaling Language Modeling with Pathways](https://arxiv.org/abs/2204.02311)
- Google, [Introducing PaLM 2](https://blog.google/technology/ai/google-palm-2-ai-large-language-model/)
- Google, [Introducing Gemini](https://blog.google/innovation-and-ai/technology/ai/google-gemini-ai/)
- Open Source Initiative, [The Open Source AI Definition](https://opensource.org/ai/open-source-ai-definition)
