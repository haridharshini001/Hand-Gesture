from pycaw.pycaw import AudioUtilities


def get_volume_controller():
    device = AudioUtilities.GetSpeakers()
    return device.EndpointVolume


def get_volume():
    try:
        volume = get_volume_controller()

        return int(
            volume.GetMasterVolumeLevelScalar() * 100
        )

    except Exception as error:
        print("Volume error:", error)
        return None


def set_volume(value):
    try:
        value = max(0, min(100, int(value)))

        volume = get_volume_controller()

        volume.SetMasterVolumeLevelScalar(
            value / 100,
            None
        )

        return {
            "success": True,
            "volume": get_volume()
        }

    except Exception as error:
        return {
            "success": False,
            "message": str(error)
        }


def change_volume(direction):
    current = get_volume()

    if current is None:
        return {
            "success": False,
            "message": "Volume control unavailable"
        }

    if direction == "up":
        new_value = min(current + 5, 100)
    else:
        new_value = max(current - 5, 0)

    return set_volume(new_value)