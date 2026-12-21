# Credits

Night Sky stands on these open sources:

| What | Source | Licence |
|------|--------|---------|
| Star positions, magnitudes, colours, names, distances (`data/stars.json`, derived) | [HYG Database v4.1](https://github.com/astronexus/HYG-Database) by David Nash / Astronomy Nexus | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Constellation lines, names and label positions (`data/constellations.json`, derived) | [d3-celestial](https://github.com/ofrohn/d3-celestial) 0.7.35 by Olaf Frohn | BSD 3-Clause |
| Sun, Moon and planet positions, rise/set, coordinate rotations (`vendor/astronomy.js`, unmodified) | [Astronomy Engine](https://github.com/cosinekitty/astronomy) 2.1.19 by Don Cross | MIT |

`data/stars.json` is an adaptation of the HYG Database and is shared under the same
CC BY-SA 4.0 licence. Changes: filtered to magnitude ≤ 6.5, RA converted to degrees,
distance converted to light-years, Bayer/Flamsteed designations formatted, fields packed.

d3-celestial licence: Copyright (c) 2015, Olaf Frohn. All rights reserved. Redistribution
and use in source and binary forms, with or without modification, are permitted provided
that the conditions of the BSD 3-Clause licence are met (see the d3-celestial repository).
