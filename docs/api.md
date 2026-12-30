# The write API

For an agent or a script on the same computer. The app has no login, so this has none either: whoever can reach the address can use it.

## The rules

- The address is `http://127.0.0.1:4646`, unless `HOME_OS_PORT` says otherwise.
- Send `Content-Type: application/json`. Send no `Origin` header.
- Answers are JSON. An error is `{"error": "why, in words"}` with status 400, 404, 409 or 500.
- 409 means that someone else changed it first. Read it again, then decide again. Never repeat the same request blindly.
- People are `a` and `b`, in the order of the settings. `GET /api/settings` gives their names. With one adult there is only `a`.
- Days look like `2026-12-03` and are days at home.
- Never write to the files in the data folder while the app runs.

## Shopping, pantry and the meal plan

`GET /api/state` gives all lists. `POST /api/household` changes them, with up to 60 changes at once. All of them happen, or none.

```
curl -s http://127.0.0.1:4646/api/household \
  -H 'Content-Type: application/json' \
  -d '{"ops":[{"op":"shopping.add","item":{"id":"agent-1764","name":"Milk"}}]}'
```

You make the `id`: any text that is new. Sending the same change twice is safe.

| op | fields |
| --- | --- |
| `shopping.add` | `item: {id, name}` |
| `shopping.remove` | `id` |
| `pantry.add` | `id`, `name`, `quantity?` |
| `pantry.update` | `id`, `name`, `categoryOverride` (empty for automatic), `quantity?` |
| `pantry.remove` | `id` |
| `pantry.tobuy` | `id`, `shoppingId` (a new id). Moves it to the shopping list. |
| `meal.set` | `day` (`Monday`), `mealType` (`breakfast`, `lunch`, `dinner`), `slot`, `expect?` |

Each change has a `status` in `results`: `done`, `exists` (it was there) or `gone` (it was not).

A `slot` is one of these. Leave `date` out for the next such weekday.

```
{"mode": "manual", "title": "Leftovers", "manual": "Leftovers", "date": "2026-12-03"}
{"mode": "recipe", "recipeId": 3, "title": "Tomato Basil Pasta", "totalTimeMinutes": 20, "date": "2026-12-03"}
""   (takes the meal out)
```

Put what you saw there in `expect`. If someone has planned something else meanwhile, you get a 409 and nothing is overwritten.

## To-dos

`GET /api/chores` gives all of them. `GET /api/top3` gives each person's most urgent three. `POST /api/chores` changes one.

```
{"op": "add", "chore": {"name": "Take the bins out", "owner": "either", "due": "2026-12-03", "repeat": {"kind": "weekly", "weekday": 4}}}
{"op": "complete", "id": "chore-...", "expectRev": 3, "person": "a"}
{"op": "move", "id": "chore-...", "expectRev": 3, "due": "2026-12-05"}
```

- `owner` is `a`, `b` or `either`.
- `repeat` is `{"kind": "none"}`, `{"kind": "daily"}`, `{"kind": "weekly", "weekday": 0 to 6}` with 0 for Sunday, or `{"kind": "every", "days": 2 to 365}`.
- The other ops are `edit` (with `chore`), `delete`, `reopen` and `assign` (with `owner`).
- `expectRev` is the `rev` you read. Every op but `add` needs it.

## Recipes

| Request | What it does |
| --- | --- |
| `GET /api/recipes?q=lentil&limit=20` | Search. Also `veg=1`, `cookable=1`, `maxMinutes=30`, `ideas=1` (respects the food choices). |
| `GET /api/recipes/3` | One recipe, with what the pantry has of it |
| `POST /api/recipes` | Add one |
| `PUT /api/recipes/3` | Replace it. Send the whole recipe and the `rev` you read. |
| `DELETE /api/recipes/3` | Delete it, for good |

```
{"title": "Beans on toast", "mealType": "breakfast,lunch", "totalTimeMinutes": 10, "servings": "2",
 "vegetarian": true, "ingredients": ["1 can beans", "2 slices bread, toasted"],
 "steps": ["Warm the beans.", "Put them on the toast."], "sourceUrl": "https://example.org/beans"}
```

Use your own words for the steps when a recipe comes from someone else's page, and keep the link.

## Water, supplements, walks and habits

`GET /api/routine/board` gives today for everyone, with counts and handles. `POST /api/routine/events` logs one thing that really happened. Never log something that nobody said.

```
{"id": "a new UUID", "person": "a", "source": "agent", "type": "water", "amountMl": 500}
{"id": "a new UUID", "person": "a", "source": "agent", "type": "supplement", "supplementId": "sa-...", "status": "taken", "expectedRevision": null, "expectedDay": "2026-12-03"}
{"id": "a new UUID", "person": "a", "source": "agent", "type": "walk", "meal": "lunch", "expectedRevision": null, "expectedDay": "2026-12-03"}
{"id": "a new UUID", "person": "a", "source": "agent", "type": "habit", "habitId": "...", "amount": 5, "expectedDay": "2026-12-03"}
```

`supplementId`, `habitId` and `expectedRevision` come from the board: `handle` and `revision` (for walks `next`). When an answer is lost, send the same request again with the same `id`: it counts once.

`POST /api/routine/events/undo` takes `{"id", "person", "source", "undoes": "id of the entry"}`. For a supplement or a walk, add `expectedRevision` and `expectedDay`.

## Reading only

| Request | What it gives |
| --- | --- |
| `GET /api/board/upcoming` | Events of today and tomorrow, and the next one after that. `failed` names calendars that couldn't be read. |
| `GET /api/board/month?month=2026-12` | A month of events |
| `GET /api/weather` | The weather at home |
| `GET /api/settings` | The settings, without calendar links |

If `failed` is not empty, or `calendars` is 0, an empty list does not mean a free day. Say so.

## Settings

`PUT /api/settings` takes `{"version": the version you read, "settings": {what changes}}`. `home.example.json` shows the fields. `npm run setup -- file.json` does the same and is simpler.

Calendar links belong in the settings page, typed in by the person. An agent has no need to see them.
