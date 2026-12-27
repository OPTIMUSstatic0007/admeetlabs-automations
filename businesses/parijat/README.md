# Clinic: Parijat Clinic

Tokens and a live queue, so patients can wait at home. A made-up business for demos.

![Canvas](../../n8n/pictures/parijat.svg)

## Show it
1. In the chat, take a token. You get number 7.
2. On the staff page, set **Running late** to 20 minutes. The patient is told.
3. Press **Next patient** until the chat says it is your turn. It warns you on the way.
4. Press **Next patient** again, then **Set follow-up**. The follow-up arrives 30 seconds later.

## Rules it keeps
The first message gives the emergency number. The chat never judges symptoms.

To load this canvas into another n8n, import `n8n/parijat.json`.
