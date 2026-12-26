import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

@pytest.mark.asyncio
async def test_chat_status_endpoint():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/api/v1/chat/status")
        assert response.status_code == 200
        data = response.json()
        assert "gemini_api_configured" in data
        assert "fallback_models" in data
        assert data.get("offline_agronomy_engine_ready") is True

@pytest.mark.asyncio
async def test_chat_message_fertilizer_query():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "What is the best fertilizer for tomato plants?",
            "language": "en-US"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        assert len(data["reply"]) > 20
        assert "Tomato" in data["reply"]
        assert "19:19:19" in data["reply"] or "NPK" in data["reply"] or "DAP" in data["reply"]

@pytest.mark.asyncio
async def test_chat_message_disease_query():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "My chilli leaves are curling downward, what pest or disease is it?",
            "language": "en-US"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        assert "Chilli" in data["reply"] or "curl" in data["reply"].lower()

@pytest.mark.asyncio
async def test_chat_message_multilingual_hindi():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "टमाटर की बीमारी का इलाज",
            "language": "hi-IN"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        assert len(data["reply"]) > 10

@pytest.mark.asyncio
async def test_chat_message_multilingual_kannada():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "ಬೆಳೆ ರೋಗ ನಿರ್ವಹಣೆ",
            "language": "kn-IN"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        assert len(data["reply"]) > 10

@pytest.mark.asyncio
async def test_chat_message_educational_what_is_crops():
    """Verify that educational queries are answered directly without asking for crop details."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "what is crops",
            "language": "en-US"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        reply = data["reply"].lower()
        # Should explain what a crop is
        assert "cultivated" in reply or "plant" in reply or "food" in reply
        # Should not blindly ask "could you provide more details about the crop you are growing" as the only answer
        assert "could you provide more details about the crop you are growing" not in reply

@pytest.mark.asyncio
async def test_chat_message_fertilizer_without_crop_caution():
    """Verify that asking for fertilizer without specifying a crop warns user and requests crop/stage."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "What fertilizer is best for my crops?",
            "language": "en-US"
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        reply = data["reply"]
        # Must prompt for the crop or growth stage and not say "I recommend using NPK 19:19:19" blindly
        assert "crop" in reply.lower()
        assert "stage" in reply.lower() or "growth" in reply.lower()
        assert "I recommend using NPK 19:19:19 fertilizer. Make sure to water the soil before application." not in reply

@pytest.mark.asyncio
async def test_chat_message_multiturn_crop_context():
    """Verify that multi-turn history provides crop context across subsequent messages."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/v1/chat/message", json={
            "message": "What fertilizer should I apply?",
            "language": "en-US",
            "history": [
                {"role": "user", "content": "I cultivate wheat on 5 acres in Haryana."},
                {"role": "model", "content": "Wheat is an excellent Rabi cereal. How can I assist with your wheat crop?"}
            ]
        })
        assert response.status_code == 200
        data = response.json()
        assert "reply" in data
        reply = data["reply"]
        # Should detect that the user is growing wheat from history and provide wheat advisory
        assert "Wheat" in reply or "wheat" in reply.lower()
        assert "DAP" in reply or "Urea" in reply or "nitrogen" in reply.lower()

@pytest.mark.asyncio
async def test_chat_chatgpt_multi_turn_flow():
    """
    Test exact multi-turn ChatGPT dialogue flow:
    Turn 1: "What fertilizer is best for my crops?" -> asks for crop & stage
    Turn 2: "Tomato" -> asks for tomato growth stage (vegetative, flowering, fruiting)
    Turn 3: "Flowering" -> delivers tomato flowering fertilizer advice
    """
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # Turn 1:
        r1 = await ac.post("/api/v1/chat/message", json={
            "message": "What fertilizer is best for my crops?",
            "language": "en-US",
            "history": []
        })
        assert r1.status_code == 200
        reply1 = r1.json()["reply"]
        assert "crop" in reply1.lower()
        assert "stage" in reply1.lower()

        # Turn 2: User answers "Tomato"
        r2 = await ac.post("/api/v1/chat/message", json={
            "message": "Tomato",
            "language": "en-US",
            "history": [
                {"role": "user", "content": "What fertilizer is best for my crops?"},
                {"role": "model", "content": reply1}
            ]
        })
        assert r2.status_code == 200
        reply2 = r2.json()["reply"]
        assert "Tomato" in reply2 or "tomato" in reply2.lower()
        assert "stage" in reply2.lower() or "flowering" in reply2.lower()

        # Turn 3: User answers "Flowering"
        r3 = await ac.post("/api/v1/chat/message", json={
            "message": "Flowering",
            "language": "en-US",
            "history": [
                {"role": "user", "content": "What fertilizer is best for my crops?"},
                {"role": "model", "content": reply1},
                {"role": "user", "content": "Tomato"},
                {"role": "model", "content": reply2}
            ]
        })
        assert r3.status_code == 200
        reply3 = r3.json()["reply"]
        assert "Tomato" in reply3
        assert "Flowering" in reply3 or "bloom" in reply3.lower()
        assert "13:0:45" in reply3 or "0:52:34" in reply3 or "Boron" in reply3 or "potassium" in reply3.lower()

@pytest.mark.asyncio
async def test_chat_follow_up_contextual_questions():
    """
    Test contextual follow-up questions:
    - 'Why is tomato best?'
    - 'What about its fertilizer?'
    - 'Is it suitable tomorrow?'
    - 'Tell me more'
    """
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        base_history = [
            {"role": "user", "content": "Which vegetable should I cultivate in red sandy loam soil this season?"},
            {"role": "model", "content": "Tomato is an excellent choice for red sandy loam soil."}
        ]

        # 1. "Why is tomato best?"
        r1 = await ac.post("/api/v1/chat/message", json={
            "message": "Why is tomato best?",
            "language": "en-US",
            "history": base_history
        })
        assert r1.status_code == 200
        reply1 = r1.json()["reply"]
        assert "Tomato" in reply1 or "tomato" in reply1.lower()
        assert "soil" in reply1.lower() or "climatic" in reply1.lower() or "market" in reply1.lower() or "yield" in reply1.lower()

        # An assistant suggestion is not a farmer-confirmed crop. Do not infer
        # it from an arbitrary client-supplied assistant message.
        unconfirmed = await ac.post("/api/v1/chat/message", json={
            "message": "What about its fertilizer?",
            "language": "en-US",
            "history": base_history,
        })
        assert unconfirmed.status_code == 200
        assert "which crop" in unconfirmed.json()["reply"].lower()
        confirmed_history = base_history + [{"role": "user", "content": "I am considering tomato."}]

        # 2. "What about its fertilizer?" (Resolves farmer-confirmed crop)
        r2 = await ac.post("/api/v1/chat/message", json={
            "message": "What about its fertilizer?",
            "language": "en-US",
            "history": confirmed_history
        })
        assert r2.status_code == 200
        reply2 = r2.json()["reply"]
        assert "Tomato" in reply2 or "tomato" in reply2.lower()
        assert "stage" in reply2.lower() or "fertilizer" in reply2.lower() or "npk" in reply2.lower()

        # 3. "Is it suitable tomorrow?"
        r3 = await ac.post("/api/v1/chat/message", json={
            "message": "Is it suitable tomorrow?",
            "language": "en-US",
            "history": confirmed_history
        })
        assert r3.status_code == 200
        reply3 = r3.json()["reply"]
        assert "Tomato" in reply3 or "tomorrow" in reply3.lower() or "weather" in reply3.lower() or "suitable" in reply3.lower()

        # 4. "Tell me more"
        r4 = await ac.post("/api/v1/chat/message", json={
            "message": "Tell me more",
            "language": "en-US",
            "history": confirmed_history
        })
        assert r4.status_code == 200
        reply4 = r4.json()["reply"]
        assert "Tomato" in reply4 or "tomato" in reply4.lower()
        assert "management" in reply4.lower() or "ipm" in reply4.lower() or "nutrition" in reply4.lower()


def test_agronomy_knowledge_kannada_and_hindi_localizers():
    from app.services.agronomy_knowledge import (
        build_agronomy_expert_response,
        format_tomorrow_suitability,
        format_tell_me_more,
        format_weather_spray_response,
        CROP_DATABASE,
    )

    sample_weather = {
        "temperature": 27,
        "rain_probability": 15,
        "wind_speed": 6,
        "weather_condition": "Clear",
    }

    # Tomorrow suitability in Kannada and Hindi
    kn_tomorrow = format_tomorrow_suitability("Tomato", "kn", sample_weather)
    assert "ಹವಾಮಾನ" in kn_tomorrow and "Tomato" in kn_tomorrow
    assert "Tomorrow's Weather" not in kn_tomorrow

    hi_tomorrow = format_tomorrow_suitability("Tomato", "hi", sample_weather)
    assert "मौसम" in hi_tomorrow and "Tomato" in hi_tomorrow
    assert "Tomorrow's Weather" not in hi_tomorrow

    # Weather spray advisory with and without live weather
    kn_spray = format_weather_spray_response(sample_weather, "kn", is_tomorrow=False)
    assert "ಸಿಂಪಡಣೆ" in kn_spray
    hi_spray = format_weather_spray_response(None, "hi", is_tomorrow=True)
    assert "छिड़काव" in hi_spray

    # Tell me more expansion
    tomato_data = CROP_DATABASE["tomato"]
    kn_more = format_tell_me_more("Tomato", "flowering", "kn", tomato_data)
    assert "ಸಮಗ್ರ ಕೀಟ ನಿರ್ವಹಣೆ" in kn_more
    hi_more = format_tell_me_more("Tomato", "flowering", "hi", tomato_data)
    assert "एकीकृत कीट प्रबंधन" in hi_more

    # Auto mode detects script; explicitly selected English is retained.
    auto_kn = build_agronomy_expert_response("ಇಂದಿನ ಹವಾಮಾನದಲ್ಲಿ ಸಿಂಪಡಿಸಬಹುದೇ?", language="auto", weather_info=sample_weather)
    assert "ಸಿಂಪಡಣೆ" in auto_kn or "ಹವಾಮಾನ" in auto_kn
    auto_hi = build_agronomy_expert_response("आज मौसम और छिड़काव कैसा है?", language="auto", weather_info=sample_weather)
    assert "छिड़काव" in auto_hi or "मौसम" in auto_hi
    explicit_en = build_agronomy_expert_response("ಇಂದಿನ ಹವಾಮಾನದಲ್ಲಿ ಸಿಂಪಡಿಸಬಹುದೇ?", language="en-US", weather_info=sample_weather)
    assert "cannot confirm a safe spray window" in explicit_en




@pytest.mark.asyncio
async def test_ragi_followup_regression():
    """Exact farmer-reported interaction through the production chat route."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        first = await ac.post("/api/v1/chat/message", json={
            "message": "What fertilizer should I use?",
            "language": "en-US", "allow_cloud": False, "use_farm_context": False,
        })
        assert first.status_code == 200
        assert "which crop" in first.json()["reply"].lower()
        history = [{"role": "user", "content": "What fertilizer should I use?"}]
        second = await ac.post("/api/v1/chat/message", json={
            "message": "Ragi", "history": history,
            "language": "en-US", "allow_cloud": False, "use_farm_context": False,
        })
        assert second.status_code == 200
        answer = second.json()
        assert answer["intent"] == "agronomy"
        assert "Ragi" in answer["reply"] and "What stage" in answer["reply"]
        assert "Grain filling" in answer["follow_up_suggestions"]
        third = await ac.post("/api/v1/chat/message", json={
            "message": "Grain filling", "history": history + [{"role": "user", "content": "Ragi"}],
            "language": "en-US", "allow_cloud": False, "use_farm_context": False,
        })
        assert third.status_code == 200
        assert "Ragi" in third.json()["reply"] and "soil test" in third.json()["reply"]
        assert "kg/acre" not in third.json()["reply"]
        kn = await ac.post("/api/v1/chat/message", json={
            "message": "ರಾಗಿ", "history": [{"role": "user", "content": "ಗೊಬ್ಬರ ಬೇಕು"}],
            "language": "auto", "allow_cloud": False, "use_farm_context": False,
        })
        assert kn.status_code == 200
        assert "ಯಾವ ಹಂತ" in kn.json()["reply"]
        assert "ಕಾಳು ತುಂಬುವ ಹಂತ" in kn.json()["follow_up_suggestions"]
