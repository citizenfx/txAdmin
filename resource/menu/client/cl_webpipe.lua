-- Prevent running if menu is disabled
if not TX_MENU_ENABLED then return end

-- =============================================
--  This file contains all Client WebPipe logic.
--  It is used to pass NUI HTTP reqs to txAdmin
-- =============================================

-- Vars
local pipeReturnCallbacks = {}
local pipeCallbackCounter = 1
local menuCloseGracePeriod = 750

-- catching all NUI requests for https://<resname>/WebPipe/
RegisterRawNuiCallback('WebPipe', function(req, cb)
    local path = req.path
    local headers = req.headers
    local body = req.body
    local method = req.method

    --Check if the menu is accessible and visible, otherwise it might be a CSRF attempt
    --Does not trigger within a 750ms grace period after the menu is closed
    if
        (not menuIsAccessible or not isMenuVisible)
        and (GetGameTimer() - tsLastMenuClose) > menuCloseGracePeriod
    then
        txPrint('^1NUI WebPipe request received the request below while the menu is not accessible or visible:')
        txPrint(('^3%s %s'):format(method, string.sub(path, 1, 100)))
        return cb({
            status = 403,
            body = '{}',
        })
    end

    -- NOTE: Waaay too verbose to print every time
    -- debugPrint(("^3WebPipe[^1%d^3]^0 ^2%s ^4%s^0"):format(pipeCallbackCounter, method, path))

    -- Check for CSRF attempt
    if not IsNuiRequestOriginValid(headers) then
        debugPrint(("^3WebPipe[^1%d^3]^0 ^1invalid origin^0"):format(pipeCallbackCounter))
        return cb({
            status = 403,
            body = '{}',
        })
    end

    local id = pipeCallbackCounter
    pipeReturnCallbacks[id] = { cb = cb }
    pipeCallbackCounter = pipeCallbackCounter + 1
    if pipeCallbackCounter > 2048 then
        pipeCallbackCounter = 1
    end

    TriggerServerEvent('txsv:webpipe:req', id, method, path, headers, body or '')
end)


-- receive the http responses from server
RegisterNetEvent('txcl:webpipe:resp', function(callbackId, statusCode, body, headers)
    local ret = pipeReturnCallbacks[callbackId]
    if not ret then return end

    if statusCode < 200 or statusCode >= 300 then
        debugPrint("^3WebPipe[^1" .. callbackId .. "^3]^0 returned non-2xx status ^1" .. statusCode .. "^0, body: " .. tostring(body))
    end

    ret.cb({
        status = statusCode,
        body = body,
        headers = headers
    })

    pipeReturnCallbacks[callbackId] = nil
    -- NOTE: Waaay too verbose to print every time
    -- debugPrint("^3WebPipe[^1" .. callbackId .. "^3]^0 ^2finished^0 (" .. #pipeReturnCallbacks .. " open)")
end)
