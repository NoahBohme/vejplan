"""Standard plans in local metres.

x runs along the road in the direction of travel for the near lane (east = +x when inserted),
y runs across it (north = +y). The road is 7 m wide, centre line at y=0, near lane y<0.
Feature types:
  sign     code, x, y            an official sign (id from static/signs/signs.json)
  cones    pts                   a row of kegler along the polyline
  barrier  pts                   afspærringsbom / skærm (red/white)
  zone     pts                   the work area (polygon)
  text     x, y, text
  measure  pts                   a dimension line with its length in metres
  lamp     x, y                  advarselslampe / blink
"""

ROAD = {"width": 7.0, "sidewalk": 2.5}


def _taper(x0, x1, y0, y1, n=6):
    return [[x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n] for i in range(n + 1)]


STANDARD_PLANS = [
    {
        "slug": "arbejde-i-koerebane-med-indsnaevring",
        "title": "Arbejde i kørebane med indsnævring",
        "summary": "Arbejdsstedet optager den ene vognbane. Trafikken passerer i den anden, og den spærrede side holder tilbage for modkørende.",
        "speed": "50 km/t",
        "use": "Ledningsarbejde, brøndarbejde og reparationer i byzone, hvor der er plads til at køre forbi i én bane.",
        "extent": [-75, 75],
        "features": [
            {"t": "zone", "pts": [[-12, -3.4], [12, -3.4], [12, -0.3], [-12, -0.3]]},
            {"t": "cones", "pts": _taper(-27, -12, -3.3, -0.3) + [[0, -0.3], [12, -0.3]]},
            {"t": "barrier", "pts": [[-12, -3.4], [-12, -0.3]]},
            {"t": "barrier", "pts": [[12, -3.4], [12, -0.3]]},
            {"t": "lamp", "x": -12, "y": -1.9},
            {"t": "sign", "code": "a39", "x": -60, "y": -5.2},
            {"t": "sign", "code": "a43-3", "x": -45, "y": -5.2},
            {"t": "sign", "code": "b18", "x": -30, "y": -5.2},
            {"t": "sign", "code": "d15-2", "x": -12, "y": -5.2},
            {"t": "sign", "code": "a39", "x": 60, "y": 5.2},
            {"t": "sign", "code": "b19", "x": 30, "y": 5.2},
            {"t": "measure", "pts": [[-60, -8], [-12, -8]]},
            {"t": "measure", "pts": [[-12, -8], [12, -8]]},
            {"t": "text", "x": 0, "y": -1.8, "text": "Arbejdsområde"},
        ],
    },
    {
        "slug": "arbejde-i-fortov",
        "title": "Arbejde i fortov",
        "summary": "Fortovet spærres på en kort strækning, og fodgængerne ledes forbi i en afskærmet gangpassage.",
        "speed": "Byzone",
        "use": "Stikledninger, fiber, kantstensarbejde og byggeri tæt på skel.",
        "extent": [-45, 45],
        "features": [
            {"t": "zone", "pts": [[-8, -6], [8, -6], [8, -3.6], [-8, -3.6]]},
            {"t": "barrier", "pts": [[-8, -6], [-8, -3.6]]},
            {"t": "barrier", "pts": [[8, -6], [8, -3.6]]},
            {"t": "barrier", "pts": [[-10, -3.4], [-8, -2.2], [8, -2.2], [10, -3.4]]},
            {"t": "lamp", "x": -8, "y": -4.8},
            {"t": "lamp", "x": 8, "y": -4.8},
            {"t": "sign", "code": "a39", "x": -35, "y": -5.2},
            {"t": "sign", "code": "d15-2", "x": -10, "y": -2.6},
            {"t": "text", "x": 0, "y": -4.8, "text": "Arbejdsområde"},
            {"t": "text", "x": 0, "y": -1.2, "text": "Gangpassage min. 1,0 m"},
            {"t": "measure", "pts": [[-8, -8], [8, -8]]},
        ],
    },
    {
        "slug": "signalreguleret-vejarbejde",
        "title": "Signalreguleret vejarbejde",
        "summary": "Alternerende ensretning med midlertidige signaler, når strækningen er for lang eller uoverskuelig til vigepligt.",
        "speed": "50-60 km/t",
        "use": "Længere arbejdsstrækninger, kurver og bakketoppe, hvor trafikanterne ikke kan se hinanden.",
        "extent": [-110, 110],
        "features": [
            {"t": "zone", "pts": [[-40, -3.4], [40, -3.4], [40, -0.3], [-40, -0.3]]},
            {"t": "cones", "pts": _taper(-55, -40, -3.3, -0.3) + [[0, -0.3], [40, -0.3]]},
            {"t": "barrier", "pts": [[-40, -3.4], [-40, -0.3]]},
            {"t": "barrier", "pts": [[40, -3.4], [40, -0.3]]},
            {"t": "sign", "code": "a39", "x": -95, "y": -5.2},
            {"t": "sign", "code": "a19", "x": -80, "y": -5.2},
            {"t": "lamp", "x": -60, "y": -4.6},
            {"t": "text", "x": -60, "y": -7.2, "text": "Signal"},
            {"t": "sign", "code": "a39", "x": 95, "y": 5.2},
            {"t": "sign", "code": "a19", "x": 80, "y": 5.2},
            {"t": "lamp", "x": 50, "y": 4.6},
            {"t": "text", "x": 50, "y": 7.2, "text": "Signal"},
            {"t": "text", "x": 0, "y": -1.8, "text": "Arbejdsområde"},
            {"t": "measure", "pts": [[-60, -8], [50, -8]]},
        ],
    },
    {
        "slug": "cykelsti-spaerret",
        "title": "Cykelsti spærret",
        "summary": "Cykelstien lukkes, og cyklisterne ledes ud på kørebanen bag en afskærmet overgang.",
        "speed": "Byzone",
        "use": "Arbejde i cykelsti eller kantsten, hvor cyklisterne kan dele kørebanen et kort stykke.",
        "extent": [-55, 45],
        "features": [
            {"t": "zone", "pts": [[-6, -5.6], [14, -5.6], [14, -3.6], [-6, -3.6]]},
            {"t": "barrier", "pts": [[-6, -5.6], [-6, -3.6]]},
            {"t": "cones", "pts": _taper(-18, -6, -3.6, -2.4, 4) + [[14, -2.4]]},
            {"t": "sign", "code": "a39", "x": -40, "y": -6.4},
            {"t": "sign", "code": "a21", "x": -28, "y": -6.4},
            {"t": "sign", "code": "d15-2", "x": -6, "y": -6.4},
            {"t": "text", "x": 4, "y": -4.6, "text": "Cykelsti spærret"},
            {"t": "measure", "pts": [[-6, -8], [14, -8]]},
        ],
    },
    {
        "slug": "vejlukning-med-omkoersel",
        "title": "Vejlukning med omkørsel",
        "summary": "Vejen lukkes helt for gennemkørsel, og trafikken skiltes ad en omkørselsrute.",
        "speed": "Alle",
        "use": "Opgravning i hele vejens bredde, broarbejde og asfaltering.",
        "extent": [-60, 60],
        "features": [
            {"t": "zone", "pts": [[-10, -3.4], [10, -3.4], [10, 3.4], [-10, 3.4]]},
            {"t": "barrier", "pts": [[-12, -3.4], [-12, 3.4]]},
            {"t": "barrier", "pts": [[12, -3.4], [12, 3.4]]},
            {"t": "lamp", "x": -12, "y": 0},
            {"t": "lamp", "x": 12, "y": 0},
            {"t": "sign", "code": "c21", "x": -15, "y": -5.2},
            {"t": "sign", "code": "c21", "x": 15, "y": 5.2},
            {"t": "sign", "code": "a39", "x": -45, "y": -5.2},
            {"t": "sign", "code": "a39", "x": 45, "y": 5.2},
            {"t": "text", "x": 0, "y": 0, "text": "Vej lukket"},
            {"t": "sign", "code": "f14", "x": -30, "y": -5.2},
            {"t": "measure", "pts": [[-45, -8], [-12, -8]]},
        ],
    },
    {
        "slug": "vejarbejde-paa-landevej",
        "title": "Vejarbejde på landevej, 80 km/t",
        "summary": "Arbejde i den ene side af en landevej med nedsat hastighed i trin og lang indsnævring.",
        "speed": "80 → 50 km/t",
        "use": "Rabatarbejde, kabellægning og vejreparation uden for byzone.",
        "extent": [-200, 120],
        "features": [
            {"t": "zone", "pts": [[-20, -3.4], [30, -3.4], [30, -0.3], [-20, -0.3]]},
            {"t": "cones", "pts": _taper(-60, -20, -3.3, -0.3, 8) + [[30, -0.3]]},
            {"t": "barrier", "pts": [[-20, -3.4], [-20, -0.3]]},
            {"t": "lamp", "x": -20, "y": -1.9},
            {"t": "sign", "code": "a39", "x": -180, "y": -5.2},
            {"t": "sign", "code": "c55-60", "x": -150, "y": -5.2},
            {"t": "sign", "code": "c55-50", "x": -110, "y": -5.2},
            {"t": "sign", "code": "a43-3", "x": -85, "y": -5.2},
            {"t": "sign", "code": "b18", "x": -65, "y": -5.2},
            {"t": "sign", "code": "b19", "x": 60, "y": 5.2},
            {"t": "sign", "code": "a39", "x": 100, "y": 5.2},
            {"t": "text", "x": 5, "y": -1.8, "text": "Arbejdsområde"},
            {"t": "measure", "pts": [[-180, -8], [-20, -8]]},
        ],
    },
]
