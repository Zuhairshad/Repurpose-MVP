import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMetaPayload } from "./webhooks";

test("parseMetaPayload accepts a normalized Graph change payload", () => {
  assert.deepEqual(
    parseMetaPayload(
      JSON.stringify({
        object: "instagram",
        entry: [
          {
            id: "account-1",
            time: 1_754_000_000,
            changes: [{ field: "media", value: { verb: "add" } }],
          },
        ],
      }),
    ),
    {
      object: "instagram",
      entry: [
        {
          id: "account-1",
          time: 1_754_000_000,
          changes: [{ field: "media", value: { verb: "add" } }],
        },
      ],
    },
  );
});

test("parseMetaPayload rejects malformed nested entries", () => {
  assert.equal(parseMetaPayload('{"object":"instagram","entry":[null]}'), null);
  assert.equal(
    parseMetaPayload(
      '{"object":"instagram","entry":[{"id":"account-1","time":1,"changes":"media"}]}',
    ),
    null,
  );
  assert.equal(
    parseMetaPayload(
      '{"object":"instagram","entry":[{"id":"account-1","time":1,"changes":[{"field":"media","value":null}]}]}',
    ),
    null,
  );
});
