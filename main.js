// Shows a player for Spotify. The player itself is a page from helper/server.mjs, which macOS keeps running.
import { chooseModel } from "./models.js";
import { setUp, setup } from "./setup.js";

export default {
  activate(mako) {
    chooseModel(mako, { id: "player-for-spotify", title: "Player for Spotify", icon: "play", jobs: [{"key": "model", "label": "Model", "about": "Works out what to play from what you type. Auto uses Haiku if Mako starts with Claude, and otherwise the agent it does start with."}] });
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
