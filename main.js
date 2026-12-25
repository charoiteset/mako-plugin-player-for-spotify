// Shows a player for Spotify. The player itself is a page from helper/server.mjs, which macOS keeps running.
import { setUp, setup } from "./setup.js";

export default {
  activate(mako) {
    mako.blocks.register("player", {
      state: { url: "" },
      refresh: 15,
      on: { setUp: (state, ctx) => setUp(mako, ctx, "player-for-spotify", "Player for Spotify") },
      async load(state, ctx) {
        try {
          state.url = JSON.parse((await ctx.datafs.read("view.json")).text).url;
        } catch (e) {
          state.url = "";
          console.log("The helper hasn't started:", e.message);
        }
      },
      render(state, ui) {
        if (state.url) return ui.column([{ kind: "browser", url: state.url, height: 1200, grow: 1, variant: "minimal" }], { fill: true }); // fills the panel; 1200 is the most Mako allows
        return setup(ui, "Player for Spotify", "play");
      },
    });
  },
};
