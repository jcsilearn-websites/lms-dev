# Power BI & Data Analytics: student guide

You will analyse a small retail business: orders, customers and products. **Your files are made just for you**, so your numbers are your own: do not compare answers with a friend, compare how you got them.

## 1. Get your files

1. Open **AI Skills Lab, Power BI & Data Analytics, Retail Sales Analysis**.
2. Choose **Download all three files (ZIP)** and unzip it, or download `orders.csv`, `customers.csv` and `products.csv` one at a time.

## 2. Load them in Power BI Desktop

1. Open Power BI Desktop and choose **Get data, Text/CSV**. Load each of the three files.
2. Choose **Transform data** to open Power Query before you load, and look at the data. The files are like real company data: **they have problems you must find and fix**.

## 3. The data issues to look for

- **Duplicate orders**: some rows in `orders.csv` appear twice with the same `order_id`. Count an order once.
- **Blank regions**: some orders have no region. They cannot be the top region.
- **Messy region names**: the same region is written with different capital letters or extra spaces (`north`, `North `, `NORTH`). Clean them (Transform, Format, Trim, then Capitalize Each Word).
- Money is in rupees with two decimals. Net revenue of a line is quantity x unit price x (1 minus the discount percent / 100).

## 4. Answer the six questions

Create **measures** (New measure) rather than dragging a column into a table: you will need them for the project check too. Type each answer in the box. Commas, a currency sign and a % sign are fine. You have a limited number of attempts: each submit tells you which questions are right, not the answers. When you get everything right you will see one way to write each measure in DAX.

## 5. Build the report and save it as a project

1. Build a report with at least 2 pages, 5 visuals of at least 3 different types, a slicer and a card.
2. Save it as a **Power BI Project**: **File, Save as**, and choose the **Power BI Project (.pbip)** type. If you do not see it, enable the preview feature under **File, Options and settings, Options, Preview features** (Power BI Project (.pbip) save option), then restart Power BI Desktop.
3. Power BI makes a folder with your `.pbip` file, a `<name>.SemanticModel` folder and a `<name>.Report` folder.
4. **Zip the WHOLE folder** (right-click the folder, Send to, Compressed (zipped) folder). Zipping only the `.pbip` file will not work.

## 6. Check your project

Open the **Project check** tab, drop the `.zip` there and read the report. It is a checklist out of 100: a good model (a fact table and two or more dimension tables, active relationships, no many-to-many), at least three measures using CALCULATE, DIVIDE and a time-intelligence function, and a report with pages, visuals, a slicer and a card. Each line that is not met says how to fix it. Your file is not kept; only the result is. You can check up to 5 times a minute.

If it says **"We could not read this project"**, read the reason: usually the folder was not zipped as a whole, or the file is a `.pbix` (save as a `.pbip` project instead).
