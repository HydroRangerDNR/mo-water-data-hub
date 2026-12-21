# How the web app is put together

One page (`site/index.html`) with tabs. Each tab is a "view". The address
after `#` picks the view and its settings, so every view can be bookmarked
and the browser Back button works, for example `#/lakes?id=HAST`.

Tabs, in order: Overview (`#/overview`, the default), Lakes (`#/lakes`),
Lake groups (`#/groups`), Streamflow (`#/streamflow`), Groundwater
(`#/groundwater`), Drought (`#/drought`), Site survey (`#/survey`, the
geoprocessing tool), About (`#/about`).

## The shared `Hub` object (site/js/shell.js)

    window.Hub = {
      views: {},                 // each view file adds itself: Hub.views.lakes = { ... }
      file(name),                // Promise of a site/data file as JSON (cached)
      go(route, params),         // open a view, e.g. Hub.go("lakes", { id: "HAST" })
      makeMap(element, options), // a Leaflet map with the basemap (site/js/mapview.js)
      ui,                        // shared building blocks (site/js/components.js)
      announce(text),            // a polite screen-reader message
    };

## A view (site/js/views/<name>.js)

    Hub.views.lakes = {
      id: "lakes",
      label: "Lakes",                 // tab text
      mount(container, params) {},    // first visit: build the view inside container
      update(params) {},              // later visits or a new #/lakes?... address
      shown() {},                     // the tab became visible (resize maps here)
    };

The shell creates one `<section>` per view, hides the others, moves focus
to the view's first heading when the tab changes, and loads the Python
engine only when the Site survey tab is first opened.

Rules for every view: a map is never the only way to see something (each
map has a table with the same records), missing values read "not
available", and every number shows its source date.
