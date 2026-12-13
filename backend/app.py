from flask import Flask, request, jsonify
from flask_cors import CORS

from brightness import (
    get_brightness,
    change_brightness
)

from volume import (
    get_volume,
    change_volume
)


app = Flask(__name__)

CORS(
    app,
    resources={
        r"/api/*": {
            "origins": [
                "http://localhost:5173",
                "http://127.0.0.1:5173"
            ]
        }
    }
)


@app.route("/api/status", methods=["GET"])
def status():

    return jsonify({
        "success": True,
        "brightness": get_brightness(),
        "volume": get_volume()
    })


@app.route("/api/control", methods=["POST"])
def control():

    data = request.get_json(silent=True) or {}

    device = data.get("device")
    direction = data.get("direction")

    if device not in ["brightness", "volume"]:
        return jsonify({
            "success": False,
            "message": "Invalid device"
        }), 400

    if direction not in ["up", "down"]:
        return jsonify({
            "success": False,
            "message": "Invalid direction"
        }), 400

    if device == "brightness":
        result = change_brightness(direction)

    else:
        result = change_volume(direction)

    status_code = 200 if result["success"] else 500

    return jsonify(result), status_code


if __name__ == "__main__":

    print("Hand Gesture Controller Backend Started")

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False
    )