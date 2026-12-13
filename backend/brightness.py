import screen_brightness_control as sbc


def get_brightness():
    try:
        values = sbc.get_brightness()

        if not values:
            return None

        return int(values[0])

    except Exception as error:
        print("Brightness error:", error)
        return None


def set_brightness(value):
    try:
        value = max(0, min(100, int(value)))

        sbc.set_brightness(value)

        return {
            "success": True,
            "brightness": get_brightness()
        }

    except Exception as error:
        return {
            "success": False,
            "message": str(error)
        }


def change_brightness(direction):
    current = get_brightness()

    if current is None:
        return {
            "success": False,
            "message": "Brightness control unavailable"
        }

    if direction == "up":
        new_value = min(current + 5, 100)
    else:
        new_value = max(current - 5, 0)

    return set_brightness(new_value)